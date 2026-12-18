import { waNumber } from '@/lib/phone';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banknote, CheckCircle2, ChevronRight, HandCoins, MessageCircle, Receipt } from 'lucide-react';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Avatar, Button, ErrorState, Field, FormError, IconBadge, Modal, Notice, PageLoader, Pill, Segmented, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { billNo } from '@/lib/bill';
import { cleanMoney, dmy, plural, prettyPhone, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { KpiTone } from '@/components/ui';
import type { DueCustomerResponse } from '@/types/api';
import { openBill } from '@/features/bills/BillsPage';

function Section({ icon, tone, title, aside, children }: { icon: ReactNode; tone?: KpiTone; title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2.5">
        <IconBadge icon={icon} tone={tone} />
        <h4 className="flex-1 text-[13.5px] font-bold">{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function DueCustomerDialog({ id, shop }: { id: number; shop?: string }) {
  const settings = useSettings();
  const q = useQuery({ queryKey: ['dues', 'customer', id], queryFn: () => apiGet<DueCustomerResponse>('dues/customer', { id }) });
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<'Cash' | 'UPI'>('Cash');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const c = q.data?.customer;
  const open = (q.data?.bills || []).filter(b => b.status === 'ok');
  const payments = q.data?.payments || [];
  const received = payments.reduce((n, p) => n + p.amount, 0);
  const remind = () => {
    if (!c) return;
    const msg = `Namaste ${c.name}, this is a reminder from ${shop || settings.shop_name}. Your pending amount is ${rs(c.due)} (${open.length} bill${open.length === 1 ? '' : 's'}). Please pay at your convenience. Thank you!`;
    window.open(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };
  const save = async () => {
    if (!c) return;
    // checked here too, so a wrong amount is told before anything is sent
    const amt = amount === null ? c.due : Number(String(amount).replace(/[^\d.]/g, ''));
    if (!(amt > 0)) return setErr('Type the amount received.');
    if (Math.round(amt * 100) > Math.round(c.due * 100)) return setErr(`This is more than ${c.name} owes (${rs(c.due)}).`);
    setBusy(true); setErr('');
    try {
      const r = await apiPost<{ due: number }>('dues/pay', { customer_id: c.id, amount: amount ?? String(c.due), method });
      queryClient.invalidateQueries({ queryKey: ['dues'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      closeDialog();
      toast.success(r.due > 0 ? `Saved · still owes ${rs(r.due)}` : `Saved · ${c.name} has paid everything`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal title={c?.name || 'Customer'} subtitle={c?.phone ? <span className="tnum">{prettyPhone(c.phone)}</span> : undefined} onClose={() => closeDialog()}
      footer={c && c.due > 0 ? <>
        <Button variant="whatsapp" className="max-md:h-11" icon={<MessageCircle className="size-4" />} onClick={remind}>WhatsApp reminder</Button>
        <Spacer /><Button variant="primary" className="max-md:h-11" loading={busy} onClick={save}>Save received</Button>
      </> : <><Spacer /><Button className="max-md:h-11" onClick={() => closeDialog()}>Close</Button></>}>
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : c && (
        <>
          {/* totals */}
          <div className="rounded-2xl border border-soil-400/20 bg-soil-100 p-4">
            <div className="flex items-center gap-3">
              <Avatar name={c.name} className="size-11" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-soil-600/80">Owes</div>
                <b className="tnum block text-[28px] font-extrabold leading-tight text-soil-600">{rs(c.due)}</b>
              </div>
              {c.due > 0 ? <Pill tone="later">Pay later</Pill> : <Pill tone="ok">Paid up</Pill>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
              <div className="rounded-xl bg-surface/70 px-3 py-2">
                <span className="text-ink-3">Unpaid bills</span>
                <b className="tnum block text-[14px] text-ink">{open.length}</b>
              </div>
              <div className="rounded-xl bg-surface/70 px-3 py-2">
                <span className="text-ink-3">Received so far</span>
                <b className="tnum block text-[14px] text-ok">{rs(received)}</b>
              </div>
            </div>
          </div>

          {/* unpaid bills */}
          <Section icon={<Receipt />} tone="soil" title="Pay later bills" aside={open.length > 0 && <span className="text-[12px] text-ink-3">Tap to open</span>}>
            <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
              {open.length ? open.map(b => (
                <li key={b.id}>
                  <button onClick={() => openBill(b.id)} aria-label={`Open bill ${billNo(b)}`}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-[13px] transition-colors duration-150 hover:bg-soft">
                    <span className="rounded-md bg-[#B42318]/[.07] px-2 py-0.5 font-mono text-[12px] font-bold text-[#B42318]">{billNo(b)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="tnum text-ink-2">{dmy(b.date)}</span>
                      {b.kind === 'custom' && b.advance > 0 && <small className="block text-ink-3">Total {rs(b.total)} · advance {rs(b.advance)}</small>}
                    </span>
                    <b className="tnum text-soil-600">{rs(b.total - (b.advance || 0))}</b>
                    <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                  </button>
                </li>
              )) : <li className="px-3.5 py-3 text-[13px] text-ink-3">No unpaid bills</li>}
            </ul>
          </Section>

          {/* payments history */}
          {payments.length > 0 && (
            <Section icon={<Banknote />} tone="ok" title="Money received" aside={<span className="text-[12px] text-ink-3">{plural(payments.length, 'payment')}</span>}>
              <ul className="divide-y divide-line-soft rounded-xl border border-line">
                {payments.map((p, i) => (
                  <li key={i} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="tnum text-ink-2">{dmy(p.at.slice(0, 10))}</span>
                      <Pill tone={p.method === 'UPI' ? 'upi' : 'cash'} className="ml-2">{p.method}</Pill>
                      {p.note && <small className="block truncate text-ink-3">{p.note}</small>}
                    </span>
                    <b className="tnum text-ok">{rs(p.amount)}</b>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* received money */}
          {c.due > 0 ? (
            <Section icon={<HandCoins />} tone="brand" title="Received money">
              <div className="grid items-start gap-3 rounded-xl border border-line bg-soft/60 p-3.5 sm:grid-cols-[1fr_auto]">
                <Field label="Amount (₹)" hint="The full amount is filled in. Change it for a part payment.">
                  <input className="input tnum h-11 text-[16px] font-semibold" inputMode="decimal" maxLength={11} value={amount ?? String(c.due)}
                    onChange={e => setAmount(cleanMoney(e.target.value))} />
                </Field>
                <div>
                  <span className="label" id="due-pay-method">Paid by</span>
                  <div aria-labelledby="due-pay-method">
                    <Segmented size="lg" value={method} onChange={setMethod} options={[{ value: 'Cash', label: 'Cash' }, { value: 'UPI', label: 'UPI' }]} className="sm:w-44 [&>button]:min-h-11 [&>button]:py-0" />
                  </div>
                </div>
              </div>
            </Section>
          ) : <Notice tone="ok" icon={<CheckCircle2 className="size-4" />}>Nothing to collect. This customer has paid everything.</Notice>}
          <FormError>{err}</FormError>
        </>
      )}
    </Modal>
  );
}
