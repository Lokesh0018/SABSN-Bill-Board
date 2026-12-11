import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { useIsOwner } from '@/stores/session';

export type PlanId = 'monthly' | 'quarterly' | 'yearly';
export interface Plan { id: PlanId; label: string; months: number; price: number; /** temporary test price from the server config */ test?: boolean }
export interface Subscription {
  plan: PlanId | null; until: string | null; days_left: number | null;
  /** none = never subscribed · active · ending = 7 days or less left · ended */
  state: 'none' | 'active' | 'ending' | 'ended';
  /** false = the app is locked (plan screen only) */
  active: boolean;
  plans: Plan[];
  /** Razorpay keys are set on the server */
  online: boolean;
  last: { plan: PlanId; amount: number; payment_id: string; at: string; until: string | null } | null;
  /** AutoPay (Razorpay subscription) that renews the plan by itself; null = off */
  autopay: { plan: PlanId; status: string; next_at: string | null; method: string | null } | null;
}

export const SUB_KEY = ['subscription'];

/** Plan status (owner only). Kept 10 min; paying, a 402 answer and window focus refresh it. */
export function useSubscription() {
  const owner = useIsOwner();
  return useQuery({ queryKey: SUB_KEY, queryFn: () => apiGet<Subscription>('subscription'), enabled: owner, staleTime: 10 * 60_000, refetchOnWindowFocus: true });
}

/** Monthly price × months vs this plan: the % saved (0 for monthly) */
export const savedPct = (plans: Plan[], p: Plan) => {
  const m = plans.find(x => x.months === 1);
  return m && p.months > 1 ? Math.round((1 - p.price / (m.price * p.months)) * 100) : 0;
};

/* ---------------- Razorpay Checkout ---------------- */
interface RazorpayAnswer { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayInstance { open: () => void; on: (ev: string, fn: (r: { error?: { description?: string } }) => void) => void }
type RazorpayCtor = new (opts: Record<string, unknown>) => RazorpayInstance;
declare global { interface Window { Razorpay?: RazorpayCtor } }

let loading: Promise<RazorpayCtor> | null = null;
/** Razorpay's checkout script, loaded only when someone pays (allowed by the server's Content-Security-Policy). */
function loadCheckout(): Promise<RazorpayCtor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay did not load')));
    s.onerror = () => { loading = null; reject(new Error('Could not load Razorpay. Check the internet connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Pay for a plan: our server makes the Razorpay order → Razorpay Checkout (UPI / cards / netbanking) →
 * our server checks Razorpay's signature and extends the plan. Resolves true when the plan is active.
 */
export async function payForPlan(plan: Plan): Promise<boolean> {
  const [Razorpay, order] = await Promise.all([
    loadCheckout(),
    apiPost<{ key: string; order_id: string; amount: number; currency: string; name: string; description: string; prefill: Record<string, string> }>('subscription/order', { plan: plan.id }),
  ]);
  return new Promise((resolve, reject) => {
    const rp = new Razorpay({
      key: order.key, order_id: order.order_id, amount: order.amount, currency: order.currency,
      name: order.name, description: order.description, prefill: order.prefill,
      theme: { color: '#0B3F2B' },
      handler: async (r: RazorpayAnswer) => {
        try {
          await apiPost('subscription/verify', { order_id: r.razorpay_order_id, payment_id: r.razorpay_payment_id, signature: r.razorpay_signature });
          await queryClient.invalidateQueries({ queryKey: SUB_KEY });
          resolve(true);
        } catch (e) { queryClient.invalidateQueries({ queryKey: SUB_KEY }); reject(e); }
      },
      modal: { ondismiss: () => { queryClient.invalidateQueries({ queryKey: SUB_KEY }); resolve(false); } },   // closed: a payment made anyway is picked up by the status check
    });
    rp.on('payment.failed', r => reject(new Error(r.error?.description || 'The payment failed. Please try again.')));
    rp.open();
  });
}

/**
 * Turn on AutoPay: Razorpay Checkout shows the mandate (UPI AutoPay / card / netbanking); the first automatic charge
 * is on the day the paid plan ends. Resolves true when the mandate is approved.
 */
export async function setupAutopay(plan: Plan): Promise<boolean> {
  const [Razorpay, sub] = await Promise.all([
    loadCheckout(),
    apiPost<{ key: string; subscription_id: string; name: string; description: string; prefill: Record<string, string> }>('subscription/autopay', { plan: plan.id }),
  ]);
  return new Promise((resolve, reject) => {
    const rp = new Razorpay({
      key: sub.key, subscription_id: sub.subscription_id, name: sub.name, description: sub.description, prefill: sub.prefill,
      theme: { color: '#0B3F2B' },
      handler: async (r: { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string }) => {
        try {
          await apiPost('subscription/autopay/verify', { subscription_id: r.razorpay_subscription_id, payment_id: r.razorpay_payment_id, signature: r.razorpay_signature });
          await queryClient.invalidateQueries({ queryKey: SUB_KEY });
          resolve(true);
        } catch (e) { queryClient.invalidateQueries({ queryKey: SUB_KEY }); reject(e); }
      },
      modal: { ondismiss: () => { queryClient.invalidateQueries({ queryKey: SUB_KEY }); resolve(false); } },
    });
    rp.on('payment.failed', r => reject(new Error(r.error?.description || 'AutoPay could not be set up. Please try again.')));
    rp.open();
  });
}

/** Turn off AutoPay (no more automatic charges; the days already paid keep running). */
export async function cancelAutopay() {
  await apiPost('subscription/autopay/cancel');
  await queryClient.invalidateQueries({ queryKey: SUB_KEY });
}
