import { apiEvents } from '@/api/client';
import { useSession } from '@/stores/session';
import { useAdminSession } from '@/features/admin/adminStore';
import { closeAllDialogs } from '@/stores/dialogs';
import { queryClient } from './queryClient';

let badgeTimer = 0;

/** Connects session answers from the API to screens. Called once at start. */
export function wireApiEvents() {
  apiEvents.onUnauthorized = msg => {
    const s = useSession.getState();
    if (s.phase === 'app') { closeAllDialogs(); queryClient.clear(); s.showLogin(msg || 'Please log in again.'); }
  };
  apiEvents.onAdminUnauthorized = msg => {
    const s = useAdminSession.getState();
    if (s.phase === 'app') { closeAllDialogs(); s.showLogin(msg || 'Please log in again.'); }
  };
  apiEvents.onPlanRequired = () => { queryClient.invalidateQueries({ queryKey: ['subscription'] }); };   // the plan ended: App shows the plan screen
  apiEvents.onBillingDisallowed = () => { useSession.getState().refreshMe(); };
  apiEvents.onMutated = () => {
    clearTimeout(badgeTimer);
    badgeTimer = window.setTimeout(() => queryClient.invalidateQueries({ queryKey: ['badges'] }), 1200);
  };
}
