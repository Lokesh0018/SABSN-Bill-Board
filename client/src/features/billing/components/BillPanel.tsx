import { useEffect, useMemo, useRef } from 'react';
import { Banknote, ChevronLeft, Clock4, Minus, NotebookPen, Plus, Printer, Smartphone, UserRound, X } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Field } from '@/components/ui';
import { useSettings } from '@/stores/session';
import { gstCalc, gstScheme } from '@/lib/gst';
import { cleanMoney, cleanPhone, dmy, pct, plural, rs, today } from '@/lib/format';
import { amountInWords } from '@/lib/words';
import { cn } from '@/lib/cn';
import type { CustomerHit, PayMode, Product } from '@/types/api';
import { DEFAULT_HINT, useCart } from '../cartStore';
import { CustomerNameInput } from './CustomerNameInput';

export interface Line { id: number; name: string; qty: number; rate: string; price: number }

/** What still stops the bill: a price for each item, customer name, Sl. No., mobile. */
export function billMissing(lines: Line[], c: { name: string; slNo: string; phone: string }) {
  if (!lines.length) return '';
  const noPrice = lines.filter(l => !(l.price > 0));
  if (noPrice.length) return `Type the price for ${noPrice.length === 1 ? noPrice[0].name : noPrice.length + ' items'}`;
  if (c.name.trim().length < 2) return 'Type the customer name';
  if (!c.slNo.trim()) return 'Type the Sl. No.';
  if (!/^[6-9]\d{9}$/.test(c.phone.trim())) return 'Type the 10-digit mobile number';
  return '';
}

export function useCartLines(products: Product[]): Line[] {
  const lines = useCart(s => s.lines);
  return useMemo(() => {
    const byId = new Map(products.map(p => [p.id, p]));
    return lines.flatMap(l => {
      const p = byId.get(l.id);
      return p ? [{ id: l.id, name: p.name, qty: l.qty, rate: l.rate, price: +(l.rate || 0) }] : [];
    });
  }, [lines, products]);
}

const MODES: { m: PayMode; label: string; icon: typeof Banknote }[] = [
  { m: 'Cash', label: 'Cash', icon: Banknote }, { m: 'UPI', label: 'UPI', icon: Smartphone }, { m: 'Later', label: 'Pay later', icon: Clock4 },
];

export function BillPanel({ lines, saving, onSave, onClose, onCustomBill }: {
  lines: Line[]; saving: boolean; onSave: () => void; onClose: () => void; onCustomBill: () => void;
}) {
  const settings = useSettings();
  const cart = useCart();
  const lookupFor = useRef('');
  const g = gstCalc(settings, lines.map(l => l.price * l.qty), cart.gstin.trim().toUpperCase());
  const pcs = lines.reduce((a, l) => a + l.qty, 0);
  const missing = billMissing(lines, cart);
  const kind = g.mode !== 'none' ? 'TAX INVOICE' : gstScheme(settings) === 'none' ? 'BILL' : 'BILL OF SUPPLY';

  // a full mobile number fills the name for old customers
  useEffect(() => {
    const p = cart.phone;
    if (p.length !== 10) { lookupFor.current = ''; return; }
    if (lookupFor.current === p) return;
    lookupFor.current = p;
    const t = setTimeout(async () => {
      try {
        const d = await apiGet<{ customer: CustomerHit | null }>('customers/lookup', { phone: p });
        if (useCart.getState().phone !== p) return;
        if (d.customer) {
          cart.setField('name', d.customer.name);
          if (d.customer.gstin) cart.setField('gstin', d.customer.gstin);
          cart.setHint('✓ Old customer: name filled in');
        } else cart.setHint('New customer: saved automatically with this bill');
      } catch (e) { cart.setHint((e as Error).message); }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.phone]);

  const pick = (c: CustomerHit) => {
    cart.setField('name', c.name);
    cart.setField('phone', c.phone);
    lookupFor.current = c.phone;
    if (c.gstin) cart.setField('gstin', c.gstin);
    cart.setHint(c.due > 0 ? `✓ ${c.name} · owes ${rs(c.due)} (Pay later)` : `✓ Old customer: ${c.name}`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={onClose} className="md:hidden">Products</Button>
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-extrabold tracking-[.16em] text-brand-500">{kind}</div>
          <h2 className="text-[17px] font-extrabold">New bill</h2>
        </div>
        <div className="text-right text-[11.5px] text-ink-3">Date<b className="block text-[13px] text-ink">{dmy(today())}</b></div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 scroll-thin">
        <div className="rounded-2xl border border-line bg-soft/70 p-3.5">
          <div className="mb-2.5 flex items-center justify-between text-[12.5px] font-bold"><span className="flex items-center gap-1.5"><UserRound className="size-4 text-brand-600" />Customer details</span> <span className="font-semibold text-ink-3">required</span></div>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Customer name *" className="col-span-2">
              <CustomerNameInput value={cart.name} onChange={v => cart.setField('name', v)} onPick={pick} />
            </Field>
            <Field label="Sl. No. *" className="col-span-2 sm:col-span-1">
              <input className="input" maxLength={20} placeholder="Your bill book number" autoComplete="off" value={cart.slNo} onChange={e => cart.setField('slNo', e.target.value)} />
            </Field>
            <Field label="Mobile *" className="col-span-2 sm:col-span-1">
              <input className="input tnum" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" autoComplete="off" value={cart.phone}
                onChange={e => { const v = cleanPhone(e.target.value); cart.setField('phone', v); if (v.length < 10) cart.setHint(v ? '' : DEFAULT_HINT); }} />
            </Field>
            <Field label="GSTIN (optional)" className="col-span-2">
              <input className="input uppercase placeholder:normal-case" maxLength={15} placeholder="Business customers only" autoComplete="off" value={cart.gstin} onChange={e => cart.setField('gstin', e.target.value.toUpperCase())} />
            </Field>
          </div>
          {cart.hint && <p className="mt-2 text-[12px] font-medium text-ok">{cart.hint}</p>}
        </div>

        {lines.length ? (
          <ul className="space-y-2">
            {lines.map(l => (
              <li key={l.id} className="rounded-xl border border-line p-2.5">
                <div className="flex items-start gap-2">
                  <b className="min-w-0 flex-1 text-[13.5px] leading-snug">{l.name}</b>
                  <button aria-label={`Remove ${l.name}`} onMouseDown={e => e.preventDefault()} onClick={() => cart.remove(l.id)} className="grid size-7 place-items-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger"><X className="size-4" /></button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <label className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">₹</span>
                    <input className={cn('input h-9 pl-7 tnum', !(l.price > 0) && 'border-soil-400/40 bg-soil-100/60')} inputMode="decimal" maxLength={11} autoComplete="off"
                      placeholder={`Price${l.qty > 1 ? ' each' : ''}`} value={l.rate} onChange={e => cart.setRate(l.id, cleanMoney(e.target.value, 8))} />
                  </label>
                  <span className="flex items-center rounded-xl border border-line">
                    <button aria-label="Less" onMouseDown={e => e.preventDefault()} onClick={() => cart.step(l.id, -1)} className="grid size-9 place-items-center text-ink-2 hover:text-brand-700"><Minus className="size-4" /></button>
                    <em className="tnum w-8 text-center text-[14px] font-bold not-italic">{l.qty}</em>
                    <button aria-label="More" onMouseDown={e => e.preventDefault()} onClick={() => cart.step(l.id, 1)} className="grid size-9 place-items-center text-ink-2 hover:text-brand-700"><Plus className="size-4" /></button>
                  </span>
                  <span className="tnum w-24 text-right text-[14px] font-bold">{l.price > 0 ? rs(l.price * l.qty) : '—'}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-line px-4 py-8 text-center">
            <b className="block text-[14px]">No products yet</b>
            <span className="text-[12.5px] text-ink-3">Tap a product photo to add it</span>
            <button onClick={onCustomBill} className="mt-3 block w-full text-[12.5px] font-semibold text-brand-700 hover:underline"><NotebookPen className="mr-1 inline size-3.5" />Or make a Custom Bill · type products by hand + advance</button>
          </div>
        )}
      </div>

      <div className="space-y-3 border-t border-line bg-soft/60 p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <small className="text-[12px] font-semibold text-ink-3">Total · {plural(pcs, 'piece')}</small>
            <div className="line-clamp-2 text-[11.5px] text-ink-3">{g.total ? amountInWords(g.total) : '—'}</div>
          </div>
          <b className="tnum text-[26px] font-extrabold text-brand-700">{rs(g.total)}</b>
        </div>
        {g.mode !== 'none' && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
            <span>{g.mode === 'add' ? 'Price' : 'Owner'} <b>{rs(g.taxable)}</b></span>
            <span>+ GST {pct(g.rate)}%{g.inter ? ' (IGST)' : ''} <b>{rs(g.tax)}</b></span>
            {g.round_off ? <span>Round off {g.round_off > 0 ? '+' : '−'}{rs(Math.abs(g.round_off))}</span> : null}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {MODES.map(({ m, label, icon: Icon }) => (
            <button key={m} onClick={() => cart.setMode(m)}
              className={cn('flex h-11 items-center justify-center gap-1.5 rounded-xl border-2 text-[13px] font-bold transition',
                cart.mode === m ? 'border-brand-700 bg-brand-50 text-brand-700' : 'border-line bg-surface text-ink-2 hover:border-ink-3/30')}>
              <Icon className="size-4" />{label}
            </button>
          ))}
        </div>
        {missing && <p className="text-[12.5px] font-semibold text-soil-600">⚠ {missing}</p>}
        <Button variant="accent" size="lg" block icon={<Printer className="size-5" />} loading={saving} disabled={!lines.length || !!missing} onClick={onSave}>
          {cart.mode === 'Later' ? 'Save · Pay later' : 'Print Bill'}
        </Button>
      </div>
    </div>
  );
}
