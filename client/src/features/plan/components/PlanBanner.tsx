import { useNavigate } from 'react-router';
import { useSession } from '@/stores/session';
import { Button } from '@/components/ui';
import { dayBefore, longDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import { payPlan } from '../razorpay';

/** Top banner: plan ends soon · payment due (grace) · read-only · AutoPay problems. */
export function PlanBanner() {
  const L = useSession(s => s.license);
  const owner = useSession(s => s.user?.role === 'owner');
  const navigate = useNavigate();
  if (!L) return null;
  const ap = L.autopay?.status || 'off';
  let tone = '', text: React.ReactNode = null, btn = 'Pay now';
  let act = () => (L.online_pay ? payPlan() : navigate('/plan'));
  if (ap === 'failed') { tone = 'ro'; text = <><b>AutoPay could not take this month's payment.</b> Pay now so billing does not stop.</>; }
  else if (ap === 'changed') { tone = 'soon'; text = <><b>Your plan or price changed.</b> Turn AutoPay on again for the new amount (one tap).</>; btn = 'Turn on AutoPay'; act = () => navigate('/plan'); }
  else if (ap === 'on' && L.state !== 'readonly') return null;
  else if (L.state === 'readonly') { tone = 'ro'; text = <><b>Plan ended on {longDate(L.valid_till)}.</b> New bills are paused · old bills can still be opened and printed.</>; }
  else if (L.state === 'grace') { tone = 'gr'; text = <><b>This month's payment is due.</b> Pay by {longDate(dayBefore(L.readonly_from))} to keep making bills.</>; }
  else if (L.days_left <= 5) { tone = 'soon'; text = L.days_left === 0 ? <b>Your plan ends today.</b> : <><b>Your plan ends in {L.days_left} day{L.days_left === 1 ? '' : 's'}</b> ({longDate(L.valid_till)}).</>; }
  if (!tone) return null;
  return (
    <div className={cn('flex items-center gap-3 border-b px-4 py-2 text-[13px] md:px-6',
      tone === 'soon' && 'border-marigold-400/30 bg-marigold-100 text-[#7A5300]',
      tone === 'gr' && 'border-saffron-300/40 bg-[#FFF0E3] text-[#8A3D00]',
      tone === 'ro' && 'border-danger/20 bg-danger-soft text-danger')}>
      <span className="flex-1">{text}</span>
      {owner && <Button size="sm" variant={tone === 'soon' ? 'accent' : 'primary'} onClick={act}>{btn}</Button>}
    </div>
  );
}
