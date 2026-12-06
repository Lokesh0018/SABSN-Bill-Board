import { useSession } from '@/stores/session';
import { DialogHost } from '@/app/DialogHost';
import { BootScreen } from './BootScreen';
import { LicensePage } from './LicensePage';
import { SetupPage } from './SetupPage';
import { LoginPage } from './LoginPage';
import { BlockedPage } from './BlockedPage';
import { PickPlanPage } from '@/features/plan/PickPlanPage';

/** Everything before the shop opens: licence key → setup → login → (new shop) pick a plan. */
export function AuthGate() {
  const phase = useSession(s => s.phase);
  const screen = {
    loading: <BootScreen />, error: <BootScreen />, license: <LicensePage />, blocked: <BlockedPage />,
    setup: <SetupPage />, login: <LoginPage />, pickPlan: <PickPlanPage />, app: null,
  }[phase];
  return <>{screen}<DialogHost /></>;
}
