import { Button, Modal, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import type { PlanResponse } from '@/types/api';
import { PLAN_ICON, cachedPlans, planNameOf, planWithFeature } from '../constants';
import { PlanSheet } from './PlanSheet';

/** Open the pay sheet for a plan (fresh prices from the server when possible). */
export async function choosePlan(id: string) {
  closeDialog();
  let d = queryClient.getQueryData<PlanResponse>(['plan']);
  try { d = await queryClient.fetchQuery({ queryKey: ['plan'], queryFn: () => apiGet<PlanResponse>('plan'), staleTime: 0 }); } catch { /* use cache */ }
  const plan = (d?.plans || cachedPlans() || []).find(x => x.id === id);
  if (plan) openDialog(<PlanSheet plan={plan} license={d?.license || useSession.getState().license || {}} />);
}

/** "This feature is in the Pro plan" card. `onSeePlans` navigates (only available inside the router). */
export function UpsellDialog({ feature, label, onSeePlans }: { feature: string; label?: string; onSeePlans?: () => void }) {
  const need = planWithFeature(feature);
  const plan = (cachedPlans() || []).find(p => p.id === need);
  const lic = useSession(s => s.license);
  return (
    <Modal title={<>🔒 {label || 'This feature'}</>} size="sm" onClose={() => closeDialog()}
      footer={<>
        <Button onClick={() => closeDialog()}>Not now</Button><Spacer />
        {onSeePlans && <Button onClick={() => { closeDialog(); onSeePlans(); }}>See plans</Button>}
        <Button variant="primary" onClick={() => choosePlan(need)}>Choose {planNameOf(need)}</Button>
      </>}>
      <div className="flex gap-3.5 rounded-2xl border border-line bg-soft p-4">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-marigold-100 to-saffron-100 text-[24px]">{PLAN_ICON[need]}</div>
        <div>
          <b className="block text-[15px]">Available in the {planNameOf(need)} plan{plan ? ` · ₹${plan.price}/month` : ''}</b>
          <span className="text-[13.5px] leading-relaxed text-ink-2">You are on <b>{lic?.plan_name}</b>. Choose {planNameOf(need)} and pay: it works at once.</span>
        </div>
      </div>
    </Modal>
  );
}
