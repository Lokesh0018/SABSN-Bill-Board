import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import { useIsOwner } from '@/stores/session';

export type PlanId = 'monthly' | 'quarterly' | 'yearly';
export interface Plan { id: PlanId; label: string; months: number; price: number }
export interface Subscription {
  plan: PlanId | null; until: string | null; days_left: number | null;
  /** none = never subscribed · active · ending = 7 days or less left · ended */
  state: 'none' | 'active' | 'ending' | 'ended';
  plans: Plan[];
  /** where to pay (null = the provider has not set a UPI ID on the server yet) */
  pay: { upi: string; payee: string } | null;
  pending: { id: number; plan: PlanId; amount: number; utr: string; at: string } | null;
  last: { plan: PlanId; amount: number; utr: string; status: 'confirmed' | 'rejected'; at: string; until: string | null } | null;
}

export const SUB_KEY = ['subscription'];

/** Plan status (owner only). Changes rarely: kept for 30 min; paying refreshes it. */
export function useSubscription() {
  const owner = useIsOwner();
  return useQuery({ queryKey: SUB_KEY, queryFn: () => apiGet<Subscription>('subscription'), enabled: owner, staleTime: 30 * 60_000 });
}

/** UPI payment link (opens GPay / PhonePe / Paytm … with the amount filled in; the same text is in the QR code) */
export const upiLink = (pay: NonNullable<Subscription['pay']>, plan: Plan) =>
  // spaces as %20 and the "@" of the UPI ID kept as it is: some UPI apps show "+" / "%40" literally otherwise
  'upi://pay?' + Object.entries({ pa: pay.upi, pn: pay.payee, am: plan.price.toFixed(2), cu: 'INR', tn: `SABSN Billing ${plan.label} plan` })
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&');

/** Monthly price × months vs this plan: the % saved (0 for monthly) */
export const savedPct = (plans: Plan[], p: Plan) => {
  const m = plans.find(x => x.months === 1);
  return m && p.months > 1 ? Math.round((1 - p.price / (m.price * p.months)) * 100) : 0;
};
