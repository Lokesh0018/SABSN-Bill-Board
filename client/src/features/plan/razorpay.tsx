/**
 * Razorpay checkout inside the app: one-tap Pay (order) and AutoPay (subscription).
 * The server verifies every payment (signature + Razorpay API + webhook), so a closed
 * window or a UPI app switch never loses a payment: we ask the server again.
 */
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { useSession } from '@/stores/session';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { notifyError, toast } from '@/lib/notify';
import { longDate } from '@/lib/format';
import type { License } from '@/types/api';
import { PaidDialog, PayWaitDialog } from './components/PaidDialog';
import { r2 } from './constants';

interface RazorpayInstance { open(): void; close(): void; on(ev: string, cb: (r: { error?: { description?: string } }) => void): void }
declare global { interface Window { Razorpay?: new (opts: Record<string, unknown>) => RazorpayInstance } }

let loading: Promise<void> | null = null;
function loadRazorpay() {
  return loading || (loading = new Promise<void>((ok, no) => {
    if (window.Razorpay) return ok();
    const sc = document.createElement('script');
    sc.src = 'https://checkout.razorpay.com/v1/checkout.js';
    sc.async = true;
    sc.onload = () => ok();
    sc.onerror = () => { loading = null; no(new Error('Could not open Razorpay. Check the internet and try again.')); };
    document.head.appendChild(sc);
  }));
}

const BRAND = '#7A1F2B';

function onPaid(license: License) {
  const s = useSession.getState();
  s.setLicense(license);
  queryClient.invalidateQueries({ queryKey: ['plan'] });
  queryClient.invalidateQueries({ queryKey: ['badges'] });
  if (s.phase === 'pickPlan') {   // first payment of a new shop: open the shop
    openDialog(<PaidDialog first license={license} />);
    setTimeout(() => location.reload(), 1500);
    return;
  }
  openDialog(<PaidDialog license={license} />);
}

interface PayStart {
  id: number; key_id: string; order_id: string; amount_paise: number; name: string; shop: string; plan: string;
  description: string; prefill: { name?: string; contact?: string; email?: string };
}
interface PayResult { status: 'paid' | 'pending'; license: License }

/** One payment for one month (optionally switching plan). Resolves when the window is gone. */
export async function payPlan(plan = ''): Promise<void> {
  let d: PayStart;
  try { [d] = await Promise.all([apiPost<PayStart>('pay/start', plan ? { plan } : {}), loadRazorpay()]); }
  catch (e) { notifyError(e); return; }

  let settled = false;
  const check = async () => {
    try {
      const r = await apiPost<PayResult>('pay/check', { id: d.id });
      if (r.status === 'paid') { settled = true; onPaid(r.license); return true; }
    } catch { /* ignore */ }
    return false;
  };

  await new Promise<void>(resolve => {
    const rz = new window.Razorpay!({
      key: d.key_id, order_id: d.order_id, amount: d.amount_paise, currency: 'INR',
      name: d.name, description: `${d.shop} · ${d.description}`, prefill: d.prefill, readonly: { contact: !!d.prefill.contact },
      notes: { shop: d.shop, plan: d.plan }, theme: { color: BRAND }, remember_customer: false, retry: { enabled: true, max_count: 3 },
      handler: async (res: Record<string, string>) => {
        settled = true;
        const wait = openDialog(<PayWaitDialog />);
        try {
          const r = await apiPost<PayResult>('pay/verify', { id: d.id, ...res });
          closeDialog(wait);
          if (r.status === 'paid') onPaid(r.license);
          else {   // Razorpay is still confirming: ask a few more times (the webhook also adds it)
            let ok = false;
            for (let i = 0; i < 6 && !ok; i++) { await new Promise(w => setTimeout(w, 5000)); ok = await check(); }
            if (!ok) toast('Payment received by Razorpay. Your plan updates in a few minutes.');
          }
        } catch (e) { closeDialog(wait); if (!(await check())) notifyError(e); }
        resolve();
      },
      modal: {
        confirm_close: true,
        ondismiss: async () => { if (!settled && !(await check())) toast('Payment not finished. Tap Pay again any time.'); resolve(); },
      },
    });
    rz.on('payment.failed', r => toast.error(r.error?.description || 'Payment failed. Please try again.'));
    rz.open();
    // came back from a UPI app: check once the page is visible again
    const onVis = () => {
      if (document.hidden || settled) return;
      document.removeEventListener('visibilitychange', onVis);
      setTimeout(() => { if (!settled) check(); }, 1500);
    };
    document.addEventListener('visibilitychange', onVis);
  });
}

interface AutopayStart {
  key_id: string; subscription_id: string; name: string; shop: string; plan: string; amount: number; first_date: string;
  prefill: { name?: string; contact?: string; email?: string };
}

/** AutoPay: approve once (UPI AutoPay / card), then the plan is paid every month by itself. */
export async function autopayOn(plan = ''): Promise<void> {
  let d: AutopayStart;
  try { [d] = await Promise.all([apiPost<AutopayStart>('autopay/start', plan ? { plan } : {}), loadRazorpay()]); }
  catch (e) { notifyError(e); return; }
  let done = false;
  await new Promise<void>(resolve => {
    const rz = new window.Razorpay!({
      key: d.key_id, subscription_id: d.subscription_id, name: d.name,
      description: `${d.shop} · ${d.plan} plan · ${r2(d.amount)} incl. GST every month (AutoPay)`,
      prefill: d.prefill, readonly: { contact: !!d.prefill.contact }, theme: { color: BRAND }, remember_customer: false,
      handler: async (res: Record<string, string>) => {
        done = true;
        try {
          const r = await apiPost<{ license: License }>('autopay/verify', res);
          useSession.getState().setLicense(r.license);
          queryClient.invalidateQueries({ queryKey: ['plan'] });
          toast.success(`AutoPay is on · first payment on ${longDate(d.first_date)}`);
          if (useSession.getState().phase === 'pickPlan') { openDialog(<PaidDialog first license={r.license} />); setTimeout(() => location.reload(), 1500); }
        } catch (e) { notifyError(e); }
        resolve();
      },
      modal: { confirm_close: true, ondismiss: () => { if (!done) toast('AutoPay not turned on. You can try again any time.'); resolve(); } },
    });
    rz.on('payment.failed', r => toast.error(r.error?.description || 'AutoPay approval failed. Please try again.'));
    rz.open();
  });
}
