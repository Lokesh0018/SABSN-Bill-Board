import { Button, Modal, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import type { License, Plan } from '@/types/api';
import { autopayOn, payPlan } from '../razorpay';
import { PLAN_ICON, r2 } from '../constants';

/** A plan was tapped: price + 18% GST = what they pay; Pay now or AutoPay. */
export function PlanSheet({ plan: p, license: L, first }: { plan: Plan; license: Partial<License>; first?: boolean }) {
  const online = first || L.online_pay !== false;
  const canAuto = online && (first || p.id === L.plan);
  const note = first ? 'Your month starts today, the day you pay.'
    : p.id === L.plan ? 'One more month is added after your current end date.'
      : `You move to ${p.name} at once. The paid month is added after your current end date.${L.autopay?.status === 'on' ? ' Your AutoPay for the old plan stops: turn it on again after paying.' : ''}`;
  return (
    <Modal title={<>{PLAN_ICON[p.id] || ''} {p.name} plan</>} size="sm" onClose={() => closeDialog()}
      footer={<>
        {canAuto && <Button onClick={() => { closeDialog(); autopayOn(p.id); }}>🔁 AutoPay {r2(p.total)} / month</Button>}
        <Spacer />
        <Button variant="primary" onClick={() => { closeDialog(); payPlan(p.id); }}>Pay {r2(p.total)}</Button>
      </>}>
      <div className="divide-y divide-line rounded-2xl border border-line">
        <div className="flex justify-between px-4 py-3 text-[14px]"><span className="text-ink-2">{p.name} · 1 month</span><b>{r2(p.price)}</b></div>
        <div className="flex justify-between px-4 py-3 text-[14px]"><span className="text-ink-2">GST {p.gst_rate || 18}%</span><b>+ {r2(p.gst)}</b></div>
        <div className="flex justify-between bg-saffron-50 px-4 py-3 text-[16px]"><span className="font-semibold">You pay</span><b className="text-brand-700">{r2(p.total)}</b></div>
      </div>
      <p className="text-[13px] text-ink-3">{note}</p>
    </Modal>
  );
}
