import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, Camera, CheckCircle2, IndianRupee, StickyNote, Trash2 } from 'lucide-react';
import { apiPost, apiUpload, apiUrl } from '@/api/client';
import { Button, Field, FormError, Modal, Segmented, Spacer, confirmAction } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { shrinkPhoto } from '@/lib/image';
import { rs2, today, toNum } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { Purchase } from '../types';
import { refreshGst } from '../queries';

const fromPaise = (v?: number) => (v ? (v / 100).toFixed(2) : '');

/** A supplier bill: for records, GSTR-4 Table 4 and the CA pack. */
export function PurchaseFormDialog({ purchase: p }: { purchase: Purchase | null }) {
  const [f, setF] = useState({
    date: p?.date || today(), inv_no: p?.inv_no || '', supplier: p?.supplier || '', gstin: p?.gstin || '',
    taxable: fromPaise(p?.taxable), cgst: fromPaise(p?.cgst), sgst: fromPaise(p?.sgst), igst: fromPaise(p?.igst), rcm: !!p?.rcm, note: p?.note || '',
  });
  const [type, setType] = useState<'local' | 'inter'>(p && p.igst ? 'inter' : 'local');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const savedId = useRef<number | null>(p?.id ?? null);   // a new purchase saved before its photo failed: Save again updates it (no duplicate)
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const total = toNum(f.taxable) + (type === 'local' ? toNum(f.cgst) + toNum(f.sgst) : toNum(f.igst));

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const saved = await apiPost<{ id: number }>('purchases/save', {
        id: savedId.current, date: f.date, inv_no: f.inv_no, supplier: f.supplier, gstin: f.gstin.trim(), taxable: f.taxable,
        cgst: type === 'local' ? f.cgst : '', sgst: type === 'local' ? f.sgst : '', igst: type === 'inter' ? f.igst : '', rcm: f.rcm, note: f.note,
      });
      savedId.current = saved.id;
      if (photo) {   // camera photos are often over the server's 5 MB (or HEIC): send a 1600 px JPEG
        const fd = new FormData(); fd.append('id', String(saved.id)); fd.append('file', (await shrinkPhoto(photo, 1600)) || photo, 'bill.jpg');
        await apiUpload('purchases/photo', fd);
      }
      closeDialog(); toast.success(p ? 'Purchase updated' : 'Purchase saved'); refreshGst();
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  const remove = () => p && confirmAction({
    title: `Delete invoice ${p.inv_no} from ${p.supplier}?`, danger: true, confirmLabel: 'Delete',
    onConfirm: async () => { await apiPost('purchases/delete', { id: p.id }); closeDialog(); toast('Purchase deleted'); refreshGst(); },
  });

  return (
    <Modal title={p ? 'Edit purchase' : 'Add purchase'} subtitle="A supplier bill, for your records, GSTR-4 Table 4 and the CA pack" onClose={() => closeDialog()}
      footer={<>{p && <Button variant="danger" className="h-11 md:h-10" icon={<Trash2 className="size-4" />} onClick={remove}>Delete</Button>}<Spacer /><Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button><Button variant="primary" className="h-11 md:h-10" loading={busy} onClick={save}>Save</Button></>}>
      <Section icon={<Building2 />} title="Supplier and invoice" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Invoice date"><input className="input" type="date" value={f.date} max={today()} onChange={set('date')} /></Field>
        <Field label="Invoice number"><input className="input" data-autofocus maxLength={40} placeholder="e.g. KE-1042" value={f.inv_no} onChange={set('inv_no')} /></Field>
        <Field label="Supplier name"><input className="input" maxLength={120} placeholder="e.g. Kurlon Enterprises" value={f.supplier} onChange={set('supplier')} /></Field>
        <Field label="Supplier GSTIN" hint="Leave empty if unregistered"><input className="input font-mono uppercase placeholder:normal-case" maxLength={15} placeholder="37ABCDE1234F1Z5" value={f.gstin} onChange={e => setF(x => ({ ...x, gstin: e.target.value.toUpperCase() }))} /></Field>
      </div>

      <Section icon={<IndianRupee />} title="Amounts" />
      <Field label="Taxable value (₹, before GST)"><input className="input tnum" inputMode="decimal" value={f.taxable} onChange={set('taxable')} /></Field>
      <div role="group" aria-label="Supplier location">
        <Segmented size="lg" value={type} onChange={setType} options={[{ value: 'local', label: 'Same state', hint: 'CGST + SGST' }, { value: 'inter', label: 'Other state', hint: 'IGST' }]} />
      </div>
      {type === 'local' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="CGST ₹"><input className="input tnum" inputMode="decimal" value={f.cgst} onChange={set('cgst')} /></Field>
          <Field label="SGST ₹"><input className="input tnum" inputMode="decimal" value={f.sgst} onChange={set('sgst')} /></Field>
        </div>
      ) : <Field label="IGST ₹"><input className="input tnum" inputMode="decimal" value={f.igst} onChange={set('igst')} /></Field>}
      <div className="flex items-center justify-between rounded-xl border border-brand-700/20 bg-brand-700/[.04] px-4 py-3">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">Invoice total</span><b className="tnum text-[18px] text-brand-800">₹{rs2(total)}</b>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-[13px] transition-colors hover:bg-soft focus-within:ring-4 focus-within:ring-leaf-500/25">
        <input type="checkbox" className="size-4 shrink-0 accent-brand-700" checked={f.rcm} onChange={e => setF(x => ({ ...x, rcm: e.target.checked }))} />
        <span>Reverse charge applies <span className="text-ink-3">(you pay the GST on this purchase)</span></span>
      </label>

      <Section icon={<StickyNote />} title="Extra (optional)" />
      <Field label="Note"><input className="input" maxLength={160} placeholder="e.g. 20 boxes" value={f.note} onChange={set('note')} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 text-[13px] font-semibold transition-colors hover:bg-soft focus-within:ring-4 focus-within:ring-leaf-500/25 md:h-10">
          <Camera className="size-4" aria-hidden />{photo || p?.photo ? 'Change bill photo' : 'Bill photo'}
          <input type="file" accept="image/*" className="sr-only" onChange={e => { const file = e.target.files?.[0] || null; setPhoto(file); if (file) setPreview(URL.createObjectURL(file)); }} />
        </label>
        <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
          {photo ? <><CheckCircle2 className="size-4 text-ok" aria-hidden />Photo added · it is saved with the purchase</>
            : p?.photo ? <><CheckCircle2 className="size-4 text-ok" aria-hidden />Photo saved · <button type="button" className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline md:min-h-0" onClick={() => setPreview(apiUrl('purchases/photo', { id: p.id, t: Date.now() }))}>view</button></>
              : 'Optional: photo of the supplier bill'}
        </span>
      </div>
      {preview && <img src={preview} alt="Supplier bill photo" className="max-h-80 w-full rounded-xl border border-line object-contain" />}
      <FormError>{err}</FormError>
    </Modal>
  );
}

function Section({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <h4 className="flex items-center gap-2 pt-1 text-[11.5px] font-semibold uppercase tracking-wide text-ink-3">
      <span className="[&>svg]:size-3.5" aria-hidden>{icon}</span>{title}
    </h4>
  );
}
