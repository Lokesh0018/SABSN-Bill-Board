import { apiEvents } from '@/api/client';
import { useSession } from '@/stores/session';
import { closeAllDialogs, openDialog } from '@/stores/dialogs';
import { queryClient } from './queryClient';
import { UpsellDialog } from '@/features/plan/components/UpsellDialog';
import { ReadonlyDialog } from '@/features/plan/components/ReadonlyDialog';

let badgeTimer = 0;

/** Connects licence / session answers from the API to screens and dialogs. Called once at start. */
export function wireApiEvents() {
  apiEvents.onUnauthorized = msg => {
    const s = useSession.getState();
    if (s.phase === 'app' || s.phase === 'pickPlan') { closeAllDialogs(); queryClient.clear(); s.showLogin(msg || 'Please log in again.'); }
  };
  apiEvents.onLicense = (code, data) => {
    const s = useSession.getState();
    if (code === 'license') { closeAllDialogs(); queryClient.clear(); s.showLicense(s.user ? 'This device was removed. Type the license key again.' : ''); }
    else if (code === 'blocked') { closeAllDialogs(); s.showBlocked(data.error); }
    else if (code === 'newshop') s.showPickPlan();
    else if (code === 'readonly') openDialog(<ReadonlyDialog message={data.error} />);
    else if (code === 'feature') openDialog(<UpsellDialog feature={data.feature || ''} label={data.error.split(' is in ')[0]} />);
  };
  apiEvents.onMutated = () => {
    clearTimeout(badgeTimer);
    badgeTimer = window.setTimeout(() => queryClient.invalidateQueries({ queryKey: ['badges'] }), 1200);
  };
}
