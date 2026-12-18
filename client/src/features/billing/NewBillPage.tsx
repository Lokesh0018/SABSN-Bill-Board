import { useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useSearchParams } from 'react-router';
import { BadgePercent, Banknote, Building2, CalendarDays, ChevronDown, Clock4, Hash, Minus, PackagePlus, Plus, QrCode, ReceiptText, Trash2, UserRound, Wallet } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, ErrorState, Field, FormError, Modal, PageHeader, PageLoader, PhoneInput, Segmented, Spacer } from '@/components/ui';
import { phoneError, splitPhone } from '@/lib/phone';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useSession, useSettings } from '@/stores/session';
import { gstCalc } from '@/lib/gst';
import { billGstin, useGstins } from '@/features/gst/queries';
import { billNo, lineAmount, newRef, piecesOf } from '@/lib/bill';
import { cleanMoney, cleanQty, daysAgo, fmtQty, pct, plural, rs, toNum, today } from '@/lib/format';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Bill } from '@/types/api';
import { printBill, printReceipt, type BillView } from '@/features/print/billActions';
import { BillConfirmDialog } from './components/BillConfirmDialog';
import { ProductPickerDialog, type Picked } from './components/ProductPickerDialog';

/** One bill line. qty is typed (2, 2.5); pid / hsn / unit come from the saved product when it was picked. */
interface Row { key: number; name: string; rate: string; qty: string; unit: string; hsn: string; pid: number | null }
type Pay = 'Cash' | 'UPI' | 'Later';
const PAY: { value: Pay; label: string; icon: React.ReactNode }[] = [
  { value: 'Cash', label: 'Cash', icon: <Banknote className="size-5" /> },
  { value: 'UPI', label: 'UPI', icon: <QrCode className="size-5" /> },
  { value: 'Later', label: 'Pay later', icon: <Clock4 className="size-5" /> },
];
let rowSeq = 0;   // stable React keys: removing a line never moves focus / typing into the wrong one
const emptyRow = (): Row => ({ key: ++rowSeq, name: '', rate: '', qty: '1', unit: '', hsn: '', pid: null });
const qtyOf = (r: Row) => toNum(r.qty);
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const MAX_QTY = 99999;

/**
 * /bill = a new bill · /bill?edit=<id> = edit a saved bill (owner): the same form, filled from that bill.
 * The key makes a fresh form whenever the mode / bill changes.
 */
export function NewBillPage() {
  const [params] = useSearchParams();
  const editId = Number(params.get('edit')) || 0;
  const q = useQuery({ queryKey: ['bills', 'get', editId], queryFn: () => apiGet<{ bill: Bill }>('bills/get', { id: editId }), enabled: !!editId, staleTime: 0 });
  if (!editId) return <BillForm key="new" />;
  if (q.isPending) return <PageLoader label="Opening the bill…" />;
  if (q.isError) return <div className="p-6"><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></div>;
  if (q.data.bill.status !== 'ok') return <div className="p-6"><ErrorState message="A cancelled bill cannot be edited." /></div>;
  return <BillForm key={editId} editing={q.data.bill} />;
}

/** The bill as the form's starting values (edit mode) */
function fromBill(b: Bill) {
  const adv = b.advance || 0;
  return {
    rows: b.items.map(l => ({ key: ++rowSeq, name: l.name, rate: String(l.rate), qty: fmtQty(l.qty), unit: l.unit || '', hsn: l.hsn || '', pid: l.product_id ?? null })) as Row[],
    f: { name: b.customer.name, slNo: b.sl_no || String(b.bill_no) as string | null, phone: b.customer.phone, date: b.date, advance: adv > 0 ? String(adv) : '', custGstin: b.customer.gstin || '' },
    pay: b.paid_by as Pay,
    by: (b.advance_by === 'UPI' ? 'UPI' : 'Cash') as 'Cash' | 'UPI',
  };
}

/** New Bill: products typed by hand + a date, paid by Cash / UPI, or Pay later (with an optional advance). */
function BillForm({ editing }: { editing?: Bill }) {
  const navigate = useNavigate();
  const start = editing ? fromBill(editing) : null;
  const max = today();
  const min = editing && editing.date < daysAgo(365) ? editing.date : daysAgo(365);   // an old bill keeps its own date
  // slNo null = not touched: the box shows the suggested next number (SABSN_001, SABSN_002 …)
  const blank = { name: '', slNo: null as string | null, phone: '', date: max, advance: '', custGstin: '' };
  const [rows, setRows] = useState<Row[]>(start?.rows ?? [emptyRow()]);
  const [f, setF] = useState(start?.f ?? blank);
  const [formKey, setFormKey] = useState(0);   // new bill → phone box back to India
  const next = useQuery({ queryKey: ['bills', 'next-slno'], queryFn: () => apiGet<{ sl_no: string }>('bills/next-slno'), staleTime: 0, enabled: !editing });
  const slNo = f.slNo ?? next.data?.sl_no ?? '';

  // a full, valid phone of an old customer fills the name (only when the name box is still empty)
  const [known, setKnown] = useState(false);
  useEffect(() => {
    const { country, national } = splitPhone(f.phone);
    if (editing || !f.phone || phoneError(country, national) || f.name.trim()) return;
    let alive = true;
    // cached per number for 10 min: retyping the same number does not ask the server again
    queryClient.fetchQuery({ queryKey: ['customer-lookup', f.phone], staleTime: 10 * 60_000,
      queryFn: () => apiGet<{ customer: { name: string; gstin?: string } | null }>('customers/lookup', { phone: f.phone }) })
      .then(d => {
        const c = d.customer;
        if (!alive || !c?.name) return;
        // a business customer's GSTIN comes back too (only into an empty box)
        setF(x => (x.name.trim() ? x : { ...x, name: c.name, custGstin: x.custGstin || c.gstin || '' }));
        setKnown(true);
      })
      .catch(() => { /* lookup is only a help */ });
    return () => { alive = false; };
  }, [f.phone]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [pay, setPay] = useState<Pay>(start?.pay ?? 'Cash');
  const [by, setBy] = useState<'Cash' | 'UPI'>(start?.by ?? 'Cash');   // how the Pay later advance was paid
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef({ ref: newRef(), sig: '' });
  const list = useRef<HTMLDivElement>(null);
  const savedRef = useRef(false);

  const filled = rows.filter(r => r.name.trim());
  const settings = useSettings();
  // GST number on this bill: one of the saved GST numbers, or '' = No GST (null = not chosen yet → the first saved one)
  const gq = useGstins();
  const gstins = gq.data || [];
  const [gstinSel, setGstin] = useState<string | null>(editing ? (editing.gstin === null || editing.gstin === undefined ? (editing.gst && editing.gst.mode !== 'none' ? billGstin(editing, settings) : '') : editing.gstin) : null);
  const gstin = gstinSel ?? (gstins[0]?.gstin || '');
  // same maths as the server: the picked GST number's own GST % is added (0 % = number printed, no GST)
  const picked = gstins.find(x => x.gstin === gstin);
  const rate = gstin ? (picked ? picked.rate : Number(editing?.gst?.rate) || 0) : 0;
  const custGstin = f.custGstin.trim().toUpperCase();
  // same maths as the server: line = price × qty to the paisa; IGST when the buyer's GSTIN is from another state
  const g = gstCalc(settings, filled.map(r => lineAmount(toNum(r.rate), qtyOf(r))), rate, GSTIN_RE.test(custGstin) ? custGstin : '', gstin);
  const total = g.total;
  const pcs = piecesOf(filled.map(r => ({ qty: qtyOf(r) })));
  const adv = toNum(f.advance);
  // Cash / UPI with an advance below the total = part paid now (that way), the rest goes to Pay later
  const partial = pay !== 'Later' && adv > 0 && adv < total;
  const sendPaidBy: Pay = partial ? 'Later' : pay;
  const sendAdv = pay === 'Later' || partial ? adv : 0;
  const sendAdvBy = pay === 'Later' ? by : pay;
  const setRow = (i: number, patch: Partial<Row>) => setRows(x => x.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  // a half-filled bill is not thrown away by a stray tap on the menu (or closing the tab)
  const dirty = editing ? true : filled.length > 0 || !!f.name.trim();
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirtyRef.current && !savedRef.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirtyRef.current && !savedRef.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // after a pick: price box of that line (empty price) or the next step. Waits for the picker to close.
  const focusRate = (i: number) => setTimeout(() => {
    const el = list.current?.querySelectorAll<HTMLInputElement>('[data-rate]')[i];
    if (el && !el.value) el.focus();
  }, 80);
  /** a picked product fills the line: its saved price (if any), HSN and unit */
  const fromPick = (p: Picked, qty = '1', key = ++rowSeq): Row => ({ key, name: p.name, rate: p.price > 0 ? String(p.price) : '', qty, unit: p.unit || '', hsn: p.hsn || '', pid: p.id ?? null });

  /**
   * Put picked products on the bill from line `at` on (an empty line there is filled). A product already on the bill
   * gets +1 qty instead of a second line. Then the first new line without a price gets the cursor.
   * (rows can't change while the picker is open, so `rows` here is current)
   */
  const addPicked = (picked: Picked[], at: number) => {
    const next = rows.slice(0, at).concat(rows.slice(at + 1).filter(r => r.name.trim() || r.rate.trim()));
    let needPrice = -1;
    for (const p of picked) {
      const same = next.findIndex(r => (p.id && r.pid === p.id) || r.name.trim().toLowerCase() === p.name.trim().toLowerCase());
      if (same >= 0) { next[same] = { ...next[same], qty: fmtQty(Math.min(MAX_QTY, qtyOf(next[same]) + 1)) }; continue; }
      if (next.length >= 50) { toast('A bill can have up to 50 lines.'); break; }
      const pos = Math.min(at, next.length);
      next.splice(pos, 0, fromPick(p));
      if (needPrice < 0 && !(p.price > 0)) needPrice = pos;
      at = pos + 1;
    }
    setRows(next.length ? next : [emptyRow()]);
    if (needPrice >= 0) focusRate(needPrice);
  };

  /** Product box tapped: an empty line → tick several products; a filled line → swap that one product */
  const pickFor = (i: number) => {
    const r = rows[i];
    if (!r.name.trim()) return openDialog(<ProductPickerDialog multiple onPick={ps => addPicked(ps, i)} />);
    openDialog(<ProductPickerDialog onPick={([p]) => {
      setRows(x => x.map((y, j) => (j === i ? fromPick(p, y.qty, y.key) : y)));
      focusRate(i);
    }} />);
  };

  /** "Add another product": tick several products; they go after the filled lines */
  const addRow = () => {
    if (rows.length >= 50) return;
    const last = rows[rows.length - 1];
    const at = last && !last.name.trim() && !last.rate.trim() ? rows.length - 1 : rows.length;
    openDialog(<ProductPickerDialog multiple onPick={ps => addPicked(ps, at)} />);
  };

  const reset = () => {
    setRows([emptyRow()]); setF(blank); setFormKey(k => k + 1); setGstin(null); setPay('Cash'); setBy('Cash'); setErr(''); setKnown(false);
    ref.current = { ref: newRef(), sig: '' };
    savedRef.current = false;
  };

  const go = async () => {
    if (busy) return;
    const items = rows.filter(r => r.name.trim() || r.rate.trim());
    const phone = f.phone;
    if (f.name.trim().length < 2) return setErr('Type the customer name.');
    if (!slNo.trim()) return setErr('Type the Sl. No. (your bill book number).');
    { const { country, national } = splitPhone(phone); const pe = phoneError(country, national); if (pe) return setErr(pe); }
    if (!f.date || f.date > max || f.date < min) return setErr('Pick the date (today or an earlier day, at most a year back).');
    if (!items.length) return setErr('Type at least one product name and its price.');
    const bad = items.find(r => !r.name.trim() || !(toNum(r.rate) > 0));
    if (bad) return setErr(bad.name.trim() ? `Type the price of "${bad.name.trim()}".` : 'Type the product name for every price.');
    const badQty = items.find(r => !(qtyOf(r) > 0) || qtyOf(r) > MAX_QTY);
    if (badQty) return setErr(`Type the quantity of "${badQty.name.trim()}" (like 2 or 2.5).`);
    if (custGstin && !GSTIN_RE.test(custGstin)) return setErr('Customer GSTIN looks wrong. It has 15 letters/numbers, e.g. 37ABCDE1234F1Z5 (or leave it empty).');
    if (adv > total) return setErr(`The advance is more than the total (${rs(total)}).`);
    if (gq.isPending) return setErr('GST numbers are still loading. Try again in a moment.');
    setErr('');
    const body = {
      name: f.name.trim(), sl_no: slNo.trim(), phone, date: f.date, gstin, customer_gstin: custGstin, paid_by: sendPaidBy, advance: sendAdv > 0 ? String(sendAdv) : '', advance_by: sendAdv > 0 ? sendAdvBy : '',
      items: items.map(r => ({ name: r.name.trim(), qty: fmtQty(qtyOf(r)), unit: r.unit, hsn: r.hsn, product_id: r.pid, rate: String(toNum(r.rate)) })),
      ...(editing ? { version: editing.version ?? null } : {}),
    };
    // the bill as it will print (same GST maths as the server)
    const now = new Date();
    const preview: Bill = {
      id: 0, bill_no: editing?.bill_no ?? '', sl_no: body.sl_no, date: f.date, time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      customer: { name: body.name, phone, gstin: custGstin }, gstin, total, gst: g, items_count: pcs,
      paid_by: sendPaidBy, kind: 'custom', advance: sendAdv, advance_by: sendAdv > 0 ? sendAdvBy : '',
      balance: sendPaidBy === 'Later' ? Math.round((total - sendAdv) * 100) / 100 : 0, status: 'ok',
      items: items.map(r => ({ name: r.name.trim(), qty: qtyOf(r), unit: r.unit, hsn: r.hsn, rate: toNum(r.rate), amount: lineAmount(toNum(r.rate), qtyOf(r)) })),
    };
    openDialog(<BillConfirmDialog bill={preview} onSave={view => save(body, view)} />);
  };

  /** Save from the preview (throws on failure: the preview shows the error and stays open) */
  const save = async (body: Record<string, unknown>, print: BillView | null) => {
    const sig = JSON.stringify(body);
    if (ref.current.sig && ref.current.sig !== sig) ref.current.ref = newRef();   // changed after a failed try = a different bill
    ref.current.sig = sig;
    setBusy(true);
    try {
      const d = editing
        ? await apiPost<{ bill: Bill }>('bills/update', { id: editing.id, ...body })
        : await apiPost<{ bill: Bill }>('bills/custom', { ref: ref.current.ref, ...body });
      const s = useSession.getState();
      if (!editing) s.setSettings({ next_bill_no: Math.max(Number(s.settings.next_bill_no) || 0, Number(d.bill.bill_no) + 1) });
      queryClient.invalidateQueries({ queryKey: ['gstins'] });
      queryClient.invalidateQueries({ queryKey: ['bills'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['dues'] });
      closeDialog();
      if (editing) {
        savedRef.current = true;   // leaving now is expected: no "unsaved bill" question
        toast.success(`Bill Sl. No. ${billNo(d.bill)} updated`);
        navigate('/bills');
      } else reset();
      if (!editing) toast.success((d.bill.balance ?? 0) > 0
        ? `Bill Sl. No. ${billNo(d.bill)} saved · balance ${rs(d.bill.balance ?? 0)} added to Pay later`
        : `Bill Sl. No. ${billNo(d.bill)} saved`);
      if (print === 'rc') await printReceipt(d.bill, s.settings);
      else if (print) printBill(d.bill, s.settings, 'a4');
    } finally { setBusy(false); }
  };

  return (
    // desktop: exactly the screen height, no page scroll; only the product list scrolls (without a visible bar)
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-5 md:px-6 lg:h-full lg:min-h-0 lg:py-5">
      {editing ? (
        <PageHeader title={`Edit bill · Sl. No. ${billNo(editing)}`} subtitle="Change anything, check the preview and save. The bill keeps its place in your records."
          actions={<Button onClick={() => navigate('/bills')} disabled={busy}>Cancel edit</Button>} />
      ) : (
        <PageHeader title="New Bill" subtitle="Type the customer and products, then choose how the bill is paid."
          actions={<Button onClick={reset} disabled={busy}>Clear</Button>} />
      )}

      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4 lg:min-h-0">
          {/* Customer */}
          <section className="card shrink-0 p-4 md:p-5">
            <SectionTitle icon={<UserRound className="size-4" />} title="Customer" />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Field label="Phone no. *" hint={known ? undefined : "A returning customer's name fills in by itself."}>
                <PhoneInput key={formKey} value={f.phone} onChange={v => setF(x => ({ ...x, phone: v }))} />
              </Field>
              <Field label="Customer name *" hint={known ? <span className="font-semibold text-ok">Returning customer · name filled from their last bill</span> : undefined}>
                <IconInput icon={<UserRound className="size-4" />}>
                  {/* plain box: no suggestion list, and browser autofill off */}
                  <input className="input pl-9" maxLength={80} placeholder="Customer's full name" value={f.name}
                    autoComplete="off" autoCorrect="off" spellCheck={false} name="bill-customer-name" data-lpignore="true" data-form-type="other"
                    onChange={e => { setKnown(false); setF(x => ({ ...x, name: e.target.value })); }} />
                </IconInput>
              </Field>
              <Field label="Sl. No. *">
                <IconInput icon={<Hash className="size-4" />}>
                  <input className="input pl-9" maxLength={20} placeholder={next.isPending ? 'Loading…' : 'e.g. SABSN_001'} value={slNo} onChange={e => setF(x => ({ ...x, slNo: e.target.value }))} />
                </IconInput>
              </Field>
              <Field label="Date">
                <IconInput icon={<CalendarDays className="size-4" />}>
                  <input className="input pl-9" type="date" value={f.date} max={max} min={min} onChange={e => setF(x => ({ ...x, date: e.target.value }))} />
                </IconInput>
              </Field>
              <Field label="GST number" className="xl:col-span-2" hint={gstins.length ? 'Printed on this bill. Manage the list on the GST page.' : 'No GST numbers saved yet: add them on the GST page.'}>
                <IconInput icon={<BadgePercent className="size-4" />}>
                  <select className="input cursor-pointer appearance-none pl-9 pr-9 font-medium" value={gstin} onChange={e => setGstin(e.target.value)}>
                    {gstins.map(x => <option key={x.id} value={x.gstin}>{x.gstin}{x.name ? ` · ${x.name}` : ''} · {x.rate > 0 ? `GST ${x.rate}%` : 'no GST %'}</option>)}
                    {/* a bill being edited may carry a number that was since removed from the list */}
                    {gstin && !gstins.some(x => x.gstin === gstin) && <option value={gstin}>{gstin} · not in the list any more</option>}
                    <option value="">No GST</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
                </IconInput>
              </Field>
              <Field label="Customer GSTIN (business, optional)"
                hint={custGstin && !GSTIN_RE.test(custGstin) ? <span className="text-danger">15 letters/numbers, e.g. 37ABCDE1234F1Z5</span>
                  : g.inter ? <span className="font-semibold text-brand-700">Other state: IGST is charged</span> : 'Printed on the bill. Another state → IGST.'}>
                <IconInput icon={<Building2 className="size-4" />}>
                  <input className="input pl-9 uppercase tnum" maxLength={15} placeholder="Leave empty for a walk-in customer" value={f.custGstin}
                    autoComplete="off" spellCheck={false} onChange={e => setF(x => ({ ...x, custGstin: e.target.value.replace(/\s/g, '').toUpperCase() }))} />
                </IconInput>
              </Field>
            </div>
          </section>

          {/* Products: fills the rest of the height; its list scrolls inside */}
          <section className="card flex flex-col p-4 md:p-5 lg:min-h-0 lg:flex-1">
            <SectionTitle icon={<ReceiptText className="size-4" />} title="Products"
              extra={<span className="text-[12.5px] text-ink-3">{pcs ? plural(pcs, 'piece') : 'No items yet'}</span>} />
            <div className="hidden shrink-0 grid-cols-[28px_minmax(0,1fr)_120px_150px_100px_36px] gap-2 px-1 pb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-3 md:grid">
              <span>#</span><span>Product</span><span>Price</span><span className="text-center">Qty</span><span className="text-right">Amount</span><span />
            </div>
            <div ref={list} className="space-y-2 no-scrollbar lg:-mx-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-1">
              {rows.map((r, i) => {
                const amt = r.name.trim() ? lineAmount(toNum(r.rate), qtyOf(r)) : 0;
                const q = qtyOf(r);
                return (
                  <div key={r.key} data-row
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-line bg-soft/40 p-2 transition focus-within:border-leaf-500/60 focus-within:bg-surface md:grid-cols-[28px_minmax(0,1fr)_120px_150px_100px_36px] md:border-transparent md:bg-transparent md:p-1 md:focus-within:border-line">
                    <span className="hidden size-7 place-items-center rounded-lg bg-line-soft text-[12px] font-bold text-ink-3 md:grid">{i + 1}</span>
                    <button type="button" onClick={() => pickFor(i)} aria-haspopup="dialog"
                      className="input flex cursor-pointer items-center gap-2 text-left transition-colors duration-200 hover:border-leaf-500/60">
                      <span className={cn('min-w-0 flex-1 truncate', !r.name && 'text-ink-3/80')}>{r.name || 'Tap to choose a product'}</span>
                      <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
                    </button>
                    <button type="button" aria-label="Remove product" disabled={rows.length === 1 && !r.name && !r.rate}
                      onClick={() => setRows(x => (x.length > 1 ? x.filter((_, j) => j !== i) : [emptyRow()]))}
                      className="grid size-9 place-items-center rounded-lg text-ink-3 transition hover:bg-danger-soft hover:text-danger disabled:opacity-30 md:order-last">
                      <Trash2 className="size-4" />
                    </button>
                    <div className="col-span-2 flex items-center gap-2 md:contents">
                      <label className="relative flex-1 md:flex-none">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">₹</span>
                        <input data-rate className="input pl-7 tnum" inputMode="decimal" maxLength={11} placeholder="Price" value={r.rate}
                          onChange={e => setRow(i, { rate: cleanMoney(e.target.value) })}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1) addRow(); } }} />
                      </label>
                      {/* quantity: type it (50, 2.5 kg) or step it by 1 */}
                      <span className={cn('flex h-10 items-center justify-between rounded-xl border border-line bg-surface', !r.name.trim() && 'opacity-40', r.name.trim() && !(q > 0) && 'border-danger')}>
                        <button type="button" aria-label={`Less ${r.name}`} disabled={!r.name.trim() || q <= 1} onClick={() => setRow(i, { qty: fmtQty(q - 1) })} className="grid h-full w-8 shrink-0 place-items-center text-ink-2 hover:text-ink disabled:opacity-40"><Minus className="size-4" /></button>
                        <input aria-label={`Quantity of ${r.name || 'product'}`} disabled={!r.name.trim()} inputMode="decimal" value={r.qty}
                          className="tnum w-full min-w-0 bg-transparent text-center font-bold outline-none"
                          onChange={e => setRow(i, { qty: cleanQty(e.target.value) })}
                          onBlur={() => { if (!(q > 0)) setRow(i, { qty: '1' }); }}
                          onFocus={e => e.target.select()} />
                        {r.unit && <span className="shrink-0 pr-0.5 text-[11.5px] font-semibold text-ink-3">{r.unit}</span>}
                        <button type="button" aria-label={`More ${r.name}`} disabled={!r.name.trim() || q + 1 > MAX_QTY} onClick={() => setRow(i, { qty: fmtQty(q + 1) })} className="grid h-full w-8 shrink-0 place-items-center text-ink-2 hover:text-ink disabled:opacity-40"><Plus className="size-4" /></button>
                      </span>
                      <b className="tnum min-w-[72px] text-right text-[14px] md:min-w-0">{amt > 0 ? rs(amt) : <span className="text-ink-3">—</span>}</b>
                    </div>
                  </div>
                );
              })}
            </div>
            <button type="button" onClick={addRow} disabled={rows.length >= 50}
              className="mt-3 flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line text-[13.5px] font-semibold text-brand-700 transition hover:border-leaf-500 hover:bg-leaf-500/5 disabled:opacity-40">
              <PackagePlus className="size-4" /> Add another product
            </button>
          </section>
        </div>

        {/* Summary */}
        <aside className="card flex flex-col gap-4 p-4 no-scrollbar md:p-5 lg:min-h-0 lg:overflow-y-auto">
          <SectionTitle icon={<Wallet className="size-4" />} title="Payment" />
          <div className="relative overflow-hidden rounded-[20px] bg-hero px-5 py-4 text-white shadow-[0_14px_30px_rgba(11,63,43,.22)]">
            <span className="text-[12px] font-medium text-white/70">Bill total</span>
            <b className="tnum block text-[28px] leading-tight">{rs(total)}</b>
            <span className="text-[12px] text-white/70">{filled.length ? `${plural(filled.length, 'product')} · ${plural(pcs, 'piece')}` : 'Add products to see the total'}</span>
            {g.tax > 0 && (
              <div className="mt-3 space-y-0.5 border-t border-white/15 pt-2 text-[12px] text-white/80">
                <div className="flex justify-between"><span>Amount</span><span className="tnum">{rs(g.taxable)}</span></div>
                <div className="flex justify-between"><span>{g.inter ? 'IGST' : 'GST'} {pct(g.rate)}%{g.mode === 'incl' ? ' (included)' : ''}</span><span className="tnum">{rs(g.tax)}</span></div>
                {g.round_off !== 0 && <div className="flex justify-between"><span>Round off</span><span className="tnum">{rs(g.round_off)}</span></div>}
              </div>
            )}
          </div>
          <div>
            <span className="label">Payment method</span>
            <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-3 gap-2">
              {PAY.map(o => (
                <button key={o.value} type="button" role="radio" aria-checked={pay === o.value} onClick={() => setPay(o.value)}
                  className={cn('flex min-h-[68px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 text-[13px] font-semibold transition-colors duration-200',
                    pay === o.value ? 'border-brand-800 bg-brand-800 text-white shadow-[0_8px_18px_rgba(11,63,43,.22)]' : 'border-line bg-white text-ink-2 hover:border-brand-700/50 hover:text-ink')}>
                  {o.icon}{o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 rounded-2xl bg-panel p-3.5">
            <Field label="Advance paid now (optional)"
              hint={partial ? `Paid by ${pay} now · ${rs(total - adv)} goes to Pay later` : undefined}>
              <span className="relative block">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">₹</span>
                <input className={cn('input pl-7 tnum', adv > total && total > 0 && 'border-danger')} inputMode="decimal" maxLength={11} placeholder="Leave empty if no advance" value={f.advance} onChange={e => setF(x => ({ ...x, advance: cleanMoney(e.target.value) }))} />
              </span>
            </Field>
            {pay === 'Later' && adv > 0 && <Segmented size="sm" value={by} onChange={setBy} options={[{ value: 'Cash', label: 'Advance by Cash' }, { value: 'UPI', label: 'Advance by UPI' }]} />}
          </div>
          <FormError>{err}</FormError>
          <Button variant="primary" size="lg" loading={busy} disabled={gq.isPending} onClick={go} className="w-full">
            {gq.isPending ? 'Loading GST numbers…' : editing ? 'Review changes' : 'Generate Bill'}
          </Button>
          {gq.isError && <p className="text-[12px] text-danger">Could not load your GST numbers: this bill can only be made without GST. Reload to try again.</p>}
        </aside>
      </div>

      {blocker.state === 'blocked' && (
        <Modal title={editing ? 'Leave without saving?' : 'Leave this bill?'} size="sm" onClose={() => blocker.reset()}
          footer={<>
            <Button onClick={() => blocker.reset()}>Stay</Button>
            <Spacer />
            <Button variant="danger" onClick={() => blocker.proceed()}>Leave</Button>
          </>}>
          <p className="text-[14px] text-ink-2">{editing ? 'Your changes to this bill are not saved yet.' : 'The customer and products you typed are not saved yet. They will be lost.'}</p>
        </Modal>
      )}
    </div>
  );
}

function SectionTitle({ icon, title, extra }: { icon: React.ReactNode; title: string; extra?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="grid size-7 place-items-center rounded-lg bg-leaf-500/15 text-brand-700">{icon}</span>
      <h2 className="flex-1 text-[15px] font-bold">{title}</h2>
      {extra}
    </div>
  );
}

function IconInput({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-3">{icon}</span>
      {children}
    </span>
  );
}
