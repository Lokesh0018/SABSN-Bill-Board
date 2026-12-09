import { useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, Segmented, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { billNo, newRef } from '@/lib/bill';
import { cleanMoney, cleanPhone, daysAgo, rs, toNum, today } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Bill } from '@/types/api';
import { BillViewDialog } from '@/features/bills/BillViewDialog';
import { autoPrint } from '@/features/print/billActions';
import { CustomerNameInput } from './CustomerNameInput';

interface Row { name: string; rate: string; qty: number }

/** Products typed by hand + a date + an advance: the balance goes to Pay later. */
export function CustomBillDialog() {
  const max = today(), min = daysAgo(365);
  const [rows, setRows] = useState<Row[]>([{ name: '', rate: '', qty: 1 }]);
  const [f, setF] = useState({ name: '', slNo: '', phone: '', date: max, advance: '' });
  const [by, setBy] = useState<'Cash' | 'UPI'>('Cash');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef({ ref: newRef(), sig: '' });

  const total = rows.reduce((s, r) => s + (r.name.trim() ? Math.round(toNum(r.rate) * 100) * r.qty : 0), 0) / 100;
  const adv = toNum(f.advance);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rs0 => rs0.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const go = async () => {
    if (busy) return;
    const items = rows.filter(r => r.name.trim() || r.rate.trim());
    const phone = cleanPhone(f.phone);
    if (f.name.trim().length < 2) return setErr('Type the customer name.');
    if (!f.slNo.trim()) return setErr('Type the Sl. No. (your bill book number).');
    if (phone.length !== 10) return setErr('Type the 10-digit customer phone number.');
    if (!f.date || f.date > max) return setErr('Pick the date (today or an earlier day).');
    if (!items.length) return setErr('Type at least one product name and its price.');
    const bad = items.find(r => !r.name.trim() || !(toNum(r.rate) > 0));
    if (bad) return setErr(bad.name.trim() ? `Type the price of "${bad.name.trim()}".` : 'Type the product name for every price.');
    if (adv > total) return setErr(`The advance is more than the total (${rs(total)}).`);
    setErr(''); setBusy(true);
    const body = {
      name: f.name.trim(), sl_no: f.slNo.trim(), phone, date: f.date, advance: adv > 0 ? String(adv) : '', advance_by: adv > 0 ? by : '',
      items: items.map(r => ({ name: r.name.trim(), qty: r.qty, rate: String(toNum(r.rate)) })),
    };
    const sig = JSON.stringify(body);
    if (ref.current.sig && ref.current.sig !== sig) ref.current.ref = newRef();   // changed after a failed try = a different bill
    ref.current.sig = sig;
    try {
      const d = await apiPost<{ bill: Bill }>('bills/custom', { ref: ref.current.ref, ...body });
      const s = useSession.getState();
      s.setSettings({ next_bill_no: Math.max(Number(s.settings.next_bill_no) || 0, Number(d.bill.bill_no) + 1) });
      queryClient.invalidateQueries({ queryKey: ['bills'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['dues'] });
      closeDialog();
      openDialog(<BillViewDialog bill={d.bill} fresh />);
      autoPrint(d.bill, s.settings);
      toast.success(`Custom bill Sl. No. ${billNo(d.bill)} · balance ${rs(d.bill.balance)} added to Pay later`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal title="Custom Bill" subtitle="Type products by hand. The balance after the advance goes to Pay later." size="lg" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={go}>Generate Bill</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Customer name *" className="sm:col-span-2">
          <CustomerNameInput autoFocus value={f.name} onChange={v => setF(x => ({ ...x, name: v }))} onPick={c => setF(x => ({ ...x, name: c.name, phone: c.phone }))} />
        </Field>
        <Field label="Sl. No. *"><input className="input" maxLength={20} placeholder="Your bill book number" value={f.slNo} onChange={e => setF(x => ({ ...x, slNo: e.target.value }))} /></Field>
        <Field label="Customer phone no. *"><input className="input tnum" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={f.phone} onChange={e => setF(x => ({ ...x, phone: cleanPhone(e.target.value) }))} /></Field>
        <Field label="Date"><input className="input" type="date" value={f.date} max={max} min={min} onChange={e => setF(x => ({ ...x, date: e.target.value }))} /></Field>
      </div>
      <div className="label !mb-0">Products</div>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 sm:flex-nowrap">
            <input className="input h-9 min-w-[160px] flex-1" maxLength={120} placeholder="Product name" value={r.name}
              onChange={e => setRow(i, { name: e.target.value, qty: e.target.value.trim() ? r.qty : 1 })} />
            <label className="relative w-28">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">₹</span>
              <input className="input h-9 pl-7 tnum" inputMode="decimal" maxLength={11} placeholder="Price" value={r.rate} onChange={e => setRow(i, { rate: cleanMoney(e.target.value) })} />
            </label>
            <span className={cn('flex items-center rounded-xl border border-line', !r.name.trim() && 'invisible')}>
              <button type="button" aria-label="Less" onClick={() => setRow(i, { qty: Math.max(1, r.qty - 1) })} className="grid size-9 place-items-center text-ink-2"><Minus className="size-4" /></button>
              <em className="tnum w-7 text-center font-bold not-italic">{r.qty}</em>
              <button type="button" aria-label="More" onClick={() => setRow(i, { qty: Math.min(9999, r.qty + 1) })} className="grid size-9 place-items-center text-ink-2"><Plus className="size-4" /></button>
            </span>
            {rows.length > 1 && <button type="button" aria-label="Remove" onClick={() => setRows(x => x.filter((_, j) => j !== i))} className="grid size-9 place-items-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger"><X className="size-4" /></button>}
          </div>
        ))}
      </div>
      <Button size="sm" onClick={() => rows.length < 50 && setRows(x => [...x, { name: '', rate: '', qty: 1 }])}>＋ Another product</Button>
      <div className="flex items-center justify-between rounded-xl bg-soft px-4 py-3"><span className="font-semibold">Total</span><b className="tnum text-[18px]">{rs(total)}</b></div>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Advance paid now (optional)"><input className="input tnum" inputMode="decimal" maxLength={11} placeholder="Leave empty if no advance" value={f.advance} onChange={e => setF(x => ({ ...x, advance: cleanMoney(e.target.value) }))} /></Field>
        <Segmented value={by} onChange={setBy} options={[{ value: 'Cash', label: 'Cash' }, { value: 'UPI', label: 'UPI' }]} className="sm:w-44" />
      </div>
      <div className="flex items-center justify-between rounded-xl border border-soil-400/30 bg-soil-100/70 px-4 py-3">
        <span className="font-semibold">Balance due <small className="font-normal text-ink-3">(goes to Pay later)</small></span>
        <b className={cn('tnum text-[18px]', adv > total && total > 0 ? 'text-danger' : 'text-soil-600')}>{rs(Math.max(0, total - adv))}</b>
      </div>
      <FormError>{err}</FormError>
    </Modal>
  );
}
