import { useSession } from '@/stores/session';
import { DialogHost } from '@/app/DialogHost';
import { BootScreen } from './BootScreen';
import { SetupPage } from './SetupPage';
import { LoginPage } from './LoginPage';

/** Everything before the shop opens: first-run setup (fresh install) or login. */
export function AuthGate() {
  const phase = useSession(s => s.phase);
  const screen = {
    loading: <BootScreen />, error: <BootScreen />,
    setup: <SetupPage />, login: <LoginPage />, app: null,
  }[phase];
  return <>{screen}<DialogHost /></>;
}
