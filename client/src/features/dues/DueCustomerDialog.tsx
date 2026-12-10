import { waNumber } from '@/lib/phone';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, ErrorState, Field, FormError, Modal, Notice, PageLoader, Segmented, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { billNo } from '@/lib/bill';
import { cleanMoney, dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { DueCustomerResponse } from '@/types/api';
import { openBill } from '@/features/bills/BillsPage';

export function DueCustomerDialog({ id, shop }: { id: number; shop?: string }) {
  const settings = useSettings();
  const q = useQuery({ queryKey: ['dues', 'customer', id], queryFn: () => apiGet<DueCustomerResponse>('dues/customer', { id }) });
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<'Cash' | 'UPI'>('Cash');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const c = q.data?.customer;
  const open = (q.data?.bills || []).filter(b => b.status === 'ok');
  const remind = () => {
    if (!c) return;
    const msg = `Namaste ${c.name}, this is a reminder from ${shop || settings.shop_name}. Your pending amount is ${rs(c.due)} (${open.length} bill${open.length === 1 ? '' : 's'}). Please pay at your convenience. Thank you!`;
    window.open(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };
  const save = async () => {
    if (!c) return;
    setBusy(true); setErr('');
    try {
      const r = await apiPost<{ due: number }>('dues/pay', { customer_id: c.id, amount: amount ?? String(c.due), method });
      queryClient.invalidateQueries({ queryKey: ['dues'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      closeDialog();
      toast.success(r.due > 0 ? `Saved · still owes ${rs(r.due)}` : `Saved · ${c.name} has paid everything`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal title={c?.name || 'Customer'} onClose={() => closeDialog()}
      footer={c && c.due > 0 ? <>
        <Button variant="whatsapp" icon={<MessageCircle className="size-4" />} onClick={remind}>WhatsApp reminder</Button>
        <Spacer /><Button variant="primary" loading={busy} onClick={save}>Save received</Button>
      </> : <><Spacer /><Button onClick={() => closeDialog()}>Close</Button></>}>
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} /> : c && (
        <>
          <div className="rounded-2xl bg-soil-100 p-4 text-center">
            <small className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">Owes</small>
            <b className="tnum block text-[28px] font-extrabold text-soil-600">{rs(c.due)}</b>
            <span className="text-[13px] text-ink-2">{c.phone}</span>
          </div>
          <div>
            <div className="label">Pay later bills</div>
            <div className="divide-y divide-line-soft rounded-xl border border-line">
              {open.length ? open.map(b => (
                <button key={b.id} onClick={() => openBill(b.id)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] hover:bg-soft">
                  <span className="flex-1">Sl. No. {billNo(b)} · {dmy(b.date)}{b.kind === 'custom' && b.advance > 0 && <><br /><small className="text-ink-3">Total {rs(b.total)} · advance {rs(b.advance)}</small></>}</span>
                  <b className="tnum">{rs(b.total - (b.advance || 0))}</b>
                </button>
              )) : <p className="px-3.5 py-2.5 text-[13px] text-ink-3">No bills</p>}
            </div>
          </div>
          {q.data.payments.length > 0 && (
            <div>
              <div className="label">Money received</div>
              <div className="divide-y divide-line-soft rounded-xl border border-line">
                {q.data.payments.map((p, i) => (
                  <div key={i} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                    <span className="flex-1">{dmy(p.at.slice(0, 10))} · {p.method}{p.note ? ' · ' + p.note : ''}</span><b className="tnum text-ok">{rs(p.amount)}</b>
                  </div>
                ))}
              </div>
            </div>
          )}
          {c.due > 0 ? (
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
              <Field label="Received money (₹)"><input className="input tnum" inputMode="decimal" maxLength={11} value={amount ?? String(c.due)} onChange={e => setAmount(cleanMoney(e.target.value))} /></Field>
              <Segmented value={method} onChange={setMethod} options={[{ value: 'Cash', label: 'Cash' }, { value: 'UPI', label: 'UPI' }]} className="sm:w-44" />
            </div>
          ) : <Notice tone="ok">✓ Nothing to collect.</Notice>}
          <FormError>{err}</FormError>
        </>
      )}
    </Modal>
  );
}
