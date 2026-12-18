import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost, apiUrl } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { closeAllDialogs } from '@/stores/dialogs';
import { useIsOwner } from '@/stores/session';
import { toast } from '@/lib/notify';

export type PlanId = 'monthly' | 'quarterly' | 'yearly';
export interface Plan { id: PlanId; label: string; months: number; price: number; test?: boolean }

export interface UpiConfig {
  upi_id: string;
  upi_name: string;
  pay_note: string;
  configured: boolean;
}

export interface PlanPayment {
  id: number;
  plan: PlanId;
  plan_label: string;
  months: number;
  amount: number;
  upi_id: string;
  utr: string;
  payer_name: string;
  user_note: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  period_from: string | null;
  period_to: string | null;
  admin_note: string;
  created_at: string | null;
  reviewed_at: string | null;
}

export interface Subscription {
  plan: PlanId | null;
  until: string | null;
  started_at: string | null;
  expires_at: string | null;
  days_left: number | null;
  hours_left: number;
  /** none = never subscribed · active · ending = 7 days or less left · ended */
  state: 'none' | 'active' | 'ending' | 'ended';
  /** false = billing is locked until admin verifies payment and approves */
  active: boolean;
  plans: Plan[];
  upi: UpiConfig;
  pending: PlanPayment | null;
  last: PlanPayment | null;
  latest_rejected: PlanPayment | null;
  history: PlanPayment[];
}

export const SUB_KEY = ['subscription'];

/** Plan status (owner only). Auto-polls every 5s while pending as a fallback to real-time SSE. */
export function useSubscription() {
  const owner = useIsOwner();
  return useQuery({
    queryKey: SUB_KEY,
    queryFn: () => apiGet<Subscription>('subscription'),
    enabled: owner,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: q => (q.state.data?.pending ? 5_000 : false),
  });
}

/** Real-time SSE listener: unlocks into the app the instant Admin approves or grants access. */
export function useSubscriptionEvents(expiresAt?: string | null, active?: boolean) {
  const owner = useIsOwner();

  useEffect(() => {
    if (!owner || typeof EventSource === 'undefined') return;
    const es = new EventSource(apiUrl('subscription/events'), { withCredentials: true });
    const onUpdate = (ev: MessageEvent) => {
      let data: { type?: string } = {};
      try { data = JSON.parse(ev.data || '{}'); } catch { /* ignore */ }
      if (data.type === 'approved' || data.type === 'granted') {
        closeAllDialogs();
        toast.success('Payment verified! Opening your account…');
      } else if (data.type === 'rejected') {
        toast.error('Payment verification rejected. Check the reason on screen.');
      } else if (data.type === 'revoked') {
        toast.error('Billing access paused by administrator.');
      }
      queryClient.invalidateQueries({ queryKey: SUB_KEY });
      queryClient.refetchQueries({ queryKey: SUB_KEY });
    };
    es.addEventListener('update', onUpdate);
    return () => { es.removeEventListener('update', onUpdate); es.close(); };
  }, [owner]);

  // Real-time expiry lock: trigger refresh at the exact expiry second when within 24 hours
  useEffect(() => {
    if (!owner || !active || !expiresAt) return;
    const ms = new Date(expiresAt.replace(' ', 'T') + '+05:30').getTime() - Date.now();
    if (!Number.isFinite(ms) || ms <= 0 || ms > 86_400_000) return;
    const t = window.setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: SUB_KEY });
      queryClient.refetchQueries({ queryKey: SUB_KEY });
    }, ms + 500);
    return () => window.clearTimeout(t);
  }, [owner, active, expiresAt]);
}

/** Monthly price × months vs this plan: the % saved (0 for monthly) */
export const savedPct = (plans: Plan[], p: Plan) => {
  const m = plans.find(x => x.months === 1);
  return m && p.months > 1 ? Math.round((1 - p.price / (m.price * p.months)) * 100) : 0;
};

/** Submit UPI payment notification (UTR) for admin verification. */
export async function submitUpiPayment(input: { plan: PlanId; utr: string; payer_name?: string; user_note?: string }) {
  const res = await apiPost<{ ok: true; payment: PlanPayment }>('subscription/pay-notify', input);
  await queryClient.invalidateQueries({ queryKey: SUB_KEY });
  return res.payment;
}

/** Cancel a still-pending payment verification request. */
export async function cancelPendingPayment(id?: number) {
  await apiPost('subscription/cancel-request', id ? { id } : {});
  await queryClient.invalidateQueries({ queryKey: SUB_KEY });
}
