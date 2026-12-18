import { useEffect, useRef, useState } from 'react';
import { Camera, Eye, EyeOff, Trash2, TrendingUp } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost, apiUpload } from '@/api/client';
import { Button, Field, FormError, IconBadge, Modal, Pill, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { shrinkPhoto } from '@/lib/image';
import { cleanMoney, dmy, fmtQty, plural, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { Product } from '@/types/api';
import { dropProduct, putProduct } from './queries';
import { ProductThumb } from './ProductThumb';
import { CategoryInput } from './CategoryInput';

interface Sales { month: { qty: number; amount: number }; all: { qty: number; amount: number; bills: number; last?: string } }

export function ProductFormDialog({ product: p }: { product: Product | null }) {
  const [name, setName] = useState(p?.name || '');
  const [category, setCategory] = useState(p?.category || '');
  // filled in on New Bill when this product is picked (all optional)
  const [price, setPrice] = useState(p && p.price > 0 ? String(p.price) : '');
  const [unit, setUnit] = useState(p?.unit || '');
  const [hsn, setHsn] = useState(p?.hsn || '');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const small = useRef<Promise<Blob | null> | null>(null);
  const [busy, setBusy] = useState<'' | 'save' | 'hide' | 'del'>('');
  const [sureDelete, setSureDelete] = useState(false);
  const [err, setErr] = useState('');
  const sales = useQuery({ queryKey: ['product-sales', p?.id], queryFn: () => apiGet<Sales>('products/sales', { id: p!.id }), enabled: !!p });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { if (!sureDelete) return; const t = setTimeout(() => setSureDelete(false), 4000); return () => clearTimeout(t); }, [sureDelete]);

  const pick = (f: File | null) => {
    setFile(f);
    small.current = f ? shrinkPhoto(f) : null;   // shrink while the owner types (5 MB camera photo → ~80 KB)
    setPreview(f ? URL.createObjectURL(f) : '');
  };

  const save = async () => {
    setBusy('save'); setErr('');
    try {
      if (hsn && !/^\d{4,8}$/.test(hsn)) { setErr('HSN must be 4 to 8 digits (or leave it empty).'); setBusy(''); return; }
      const d = await apiPost<{ product: Product }>('products/save', { id: p?.id ?? null, name, category, price, unit: unit.trim(), hsn });
      let prod = d.product;
      if (file) {
        const fd = new FormData();
        fd.append('id', String(prod.id));
        fd.append('file', (await small.current) || file, 'photo.jpg');
        const ph = await apiUpload<{ photo: string }>('products/photo', fd);
        prod = { ...prod, photo: ph.photo };
      }
      putProduct(prod);
      closeDialog();
      toast.success('Product saved');
    } catch (e) { setErr(errorText(e)); setBusy(''); }
  };

  const toggleHide = async () => {
    if (!p) return;
    setBusy('hide'); setErr('');
    try {
      await apiPost('products/hide', { id: p.id, show: !p.active });
      putProduct({ ...p, active: !p.active });
      closeDialog();
      toast(p.active ? 'Hidden from New Bill' : 'Shown again');
    } catch (e) { setErr(errorText(e)); setBusy(''); }
  };

  const remove = async () => {
    if (!p) return;
    if (!sureDelete) { setSureDelete(true); return; }
    setBusy('del'); setErr('');
    try {
      await apiPost('products/delete', { id: p.id });
      dropProduct(p.id);
      closeDialog();
      toast(`Deleted: ${p.name}`);
    } catch (e) { setErr(errorText(e)); setBusy(''); }
  };

  const stillHidden = p && !p.active;
  return (
    <Modal title={p ? p.name : 'Add product'} onClose={() => closeDialog()}
      subtitle={p ? (stillHidden ? 'Hidden: not shown on New Bill' : 'Shown on New Bill') : 'It shows on New Bill as soon as you save'}
      headerExtra={stillHidden ? <Pill>Hidden</Pill> : undefined}
      footer={<>
        {p && <>
          <Button variant="danger" icon={<Trash2 className="size-4" />} loading={busy === 'del'} onClick={remove}>{sureDelete ? 'Tap again to delete' : 'Delete'}</Button>
          <Button icon={p.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />} loading={busy === 'hide'} onClick={toggleHide}>{p.active ? 'Hide' : 'Show again'}</Button>
        </>}
        <Spacer />
        <Button onClick={() => closeDialog()}>Close</Button>
        <Button variant="primary" loading={busy === 'save'} onClick={save}>Save</Button>
      </>}>
      {/* photo */}
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-soft/60 p-3">
        <ProductThumb photo={p?.photo} src={preview || undefined} name={name || 'New'} className="size-20 rounded-2xl text-[20px] ring-1 ring-line" />
        <div className="min-w-0 flex-1">
          <b className="block text-[13.5px]">Photo</b>
          <span className="block text-[12px] text-ink-3">{file ? file.name : p?.photo ? 'Shown on New Bill to find it fast' : 'Optional. Helps staff find it fast.'}</span>
          <label className="mt-2 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold transition-colors hover:bg-soft focus-within:ring-2 focus-within:ring-brand-500">
            <Camera className="size-4" aria-hidden />{p?.photo || file ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => pick(e.target.files?.[0] || null)} />
          </label>
        </div>
      </div>
      <Field label="Product name">
        <input className="input" data-autofocus maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Rose plant (red)" />
      </Field>
      <div>
        <label htmlFor="product-category" className="label">Category</label>
        <CategoryInput id="product-category" value={category} onChange={setCategory} />
        <span className="mt-1 block text-[12px] text-ink-3">Tap to pick a category you already use, or type a new one.</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Price (optional)" hint="Fills in on New Bill">
          <span className="relative block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">₹</span>
            <input className="input pl-7 tnum" inputMode="decimal" maxLength={12} placeholder="0" value={price} onChange={e => setPrice(cleanMoney(e.target.value))} />
          </span>
        </Field>
        <Field label="Sold per" hint="Empty = pieces">
          <input className="input" list="product-units" maxLength={12} placeholder="piece" value={unit} onChange={e => setUnit(e.target.value.replace(/[^\p{L}. ]/gu, ''))} />
          <datalist id="product-units">{['kg', 'g', 'bag', 'L', 'ml', 'm', 'ft', 'sq.ft', 'tray', 'bundle', 'dozen'].map(u => <option key={u} value={u} />)}</datalist>
        </Field>
        <Field label="HSN (optional)" hint="Printed on GST bills">
          <input className="input tnum" inputMode="numeric" maxLength={8} placeholder="e.g. 0602" value={hsn} onChange={e => setHsn(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      {p && (
        <section>
          <div className="mb-2 flex items-center gap-2">
            <IconBadge icon={<TrendingUp />} />
            <b className="text-[13.5px]">Sales of this product</b>
          </div>
          {sales.data ? (
            <div className="grid grid-cols-2 gap-2.5">
              <SaleTile label="This month" amount={sales.data.month.amount} line={`${fmtQty(sales.data.month.qty)}${p.unit ? ` ${p.unit}` : ''} sold`} />
              <SaleTile label="All time" amount={sales.data.all.amount} line={`${fmtQty(sales.data.all.qty)}${p.unit ? ` ${p.unit}` : ''} sold · ${plural(sales.data.all.bills, 'bill')}`} />
              {sales.data.all.last && <p className="col-span-2 text-[12px] text-ink-3">Last sold on {dmy(sales.data.all.last)}</p>}
            </div>
          ) : sales.isError ? (
            <p className="text-[13px] text-ink-3">Could not load sales.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-[68px] animate-pulse rounded-xl bg-line-soft" /><div className="h-[68px] animate-pulse rounded-xl bg-line-soft" />
            </div>
          )}
        </section>
      )}
      <FormError>{err}</FormError>
    </Modal>
  );
}

function SaleTile({ label, amount, line }: { label: string; amount: number; line: string }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <b className="tnum block text-[17px] leading-tight">{rs(amount)}</b>
      <span className="tnum block truncate text-[12px] text-ink-3">{line}</span>
    </div>
  );
}
