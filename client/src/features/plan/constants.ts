import type { Plan } from '@/types/api';
import { queryClient } from '@/app/queryClient';

export const PLAN_ICON: Record<string, string> = { standard: '🥉', pro: '⭐', advanced: '👑' };
export const planNameOf = (id: string) => ({ standard: 'Standard', pro: 'Pro', advanced: 'Advanced' } as Record<string, string>)[id] || id;

export const PLAN_POINTS: Record<string, string[]> = {
  standard: ['Bills, products, customers', 'A4 bill + 3-inch receipt + WhatsApp', 'Pay later customers', 'Unlimited phones'],
  pro: ['Everything in Standard', 'GST returns + GST on bills', 'Excel product import', 'Full reports'],
  advanced: ['Everything in Pro', 'Purchase bills + CA pack', 'Full backup', 'Priority help'],
};

const FALLBACK = [
  { id: 'pro', features: ['import', 'scan', 'reports_full', 'gst', 'gst_bills'] },
  { id: 'advanced', features: ['purchases', 'ca_pack', 'backup', 'priority'] },
];

export const cachedPlans = (): Plan[] | undefined =>
  queryClient.getQueryData<{ plans: Plan[] }>(['plan'])?.plans || queryClient.getQueryData<{ plans: Plan[] }>(['plans'])?.plans;

/** Cheapest plan that has this feature */
export const planWithFeature = (f: string) =>
  ((cachedPlans() || FALLBACK) as { id: string; features: string[] }[]).find(p => (p.features || []).includes(f))?.id || 'advanced';

export const r2 = (n: number) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
