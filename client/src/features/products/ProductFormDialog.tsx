import { useEffect, useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost, apiUpload } from '@/api/client';
import { Button, Field, FormError, Modal, Notice, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { shrinkPhoto } from '@/lib/image';
import { dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { Product } from '@/types/api';
import { dropProduct, putProduct, useProducts } from './queries';
import { ProductThumb } from './ProductThumb';

interface Sales { month: { qty: number; amount: number }; all: { qty: number; amount: number; bills: number; last?: string } }

export function ProductFormDialog({ product: p }: { product: Product | null }) {
  const { data } = useProducts();
  const [name, setName] = useState(p?.name || '');
  const [category, setCategory] = useState(p?.category || '');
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
      const d = await apiPost<{ product: Product }>('products/save', { id: p?.id ?? null, name, category });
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

  return (
    <Modal title={p ? `Edit: ${p.name}` : 'Add product'} onClose={() => closeDialog()}
      footer={<>
        {p && <>
          <Button variant="danger" icon={<Trash2 className="size-4" />} loading={busy === 'del'} onClick={remove}>{sureDelete ? 'Tap again to delete' : 'Delete'}</Button>
          <Button loading={busy === 'hide'} onClick={toggleHide}>{p.active ? 'Hide' : 'Show again'}</Button>
        </>}
        <Spacer />
        <Button onClick={() => closeDialog()}>Close</Button>
        <Button variant="primary" loading={busy === 'save'} onClick={save}>Save</Button>
      </>}>
      <div className="flex items-center gap-4">
        <ProductThumb photo={p?.photo} src={preview || undefined} name={name || 'New'} className="size-20 rounded-2xl text-[20px]" />
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-soft">
          <Camera className="size-4" />{p?.photo || file ? 'Change photo' : 'Add photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => pick(e.target.files?.[0] || null)} />
        </label>
      </div>
      <Field label="Product name">
        <input className="input" data-autofocus maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Basmati Rice 5 kg" />
      </Field>
      <Field label="Category">
        <input className="input" list="catlist" maxLength={60} value={category} onChange={e => setCategory(e.target.value)} placeholder="e.g. Groceries" />
        <datalist id="catlist">{(data?.categories || []).map(c => <option key={c} value={c} />)}</datalist>
      </Field>
      <Notice tone="neutral">The price is typed on every bill, so no price is saved here.</Notice>
      {p && (
        <div className="rounded-xl border border-line p-3.5">
          <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-3">Sales of this product</div>
          {sales.data ? (
            <p className="text-[13px] leading-relaxed">
              This month: <b>{sales.data.month.qty}</b> sold · <b>{rs(sales.data.month.amount)}</b><br />
              All time: <b>{sales.data.all.qty}</b> sold in {sales.data.all.bills} bills · <b>{rs(sales.data.all.amount)}</b>
              {sales.data.all.last ? ` · last sold ${dmy(sales.data.all.last)}` : ''}
            </p>
          ) : <p className="text-[13px] text-ink-3">Loading…</p>}
        </div>
      )}
      <FormError>{err}</FormError>
    </Modal>
  );
}
