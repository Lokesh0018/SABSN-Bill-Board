import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { useSession } from '@/stores/session';
import { preloadEverydayPages, router } from './router';
import { wireApiEvents } from './wireApiEvents';
import { AuthGate } from '@/features/auth/AuthGate';
import { PageLoader } from '@/components/ui';
import { PlanScreen } from '@/features/subscription/SubscriptionSection';
import { useSubscription } from '@/features/subscription/queries';
import { DialogHost } from './DialogHost';

wireApiEvents();

export function App() {
  const phase = useSession(s => s.phase);
  const boot = useSession(s => s.boot);
  useEffect(() => { boot(); }, [boot]);
  useEffect(() => { if (phase === 'app') preloadEverydayPages(); }, [phase]);   // Dashboard, New Bill, Bills ready before they are opened

  if (phase !== 'app') return <AuthGate />;
  return <PlanGate />;
}

/**
 * After login: no active plan = the plan screen only (the server refuses every feature until then too).
 * If the plan status cannot be loaded, the app opens and the server's own check still applies.
 */
function PlanGate() {
  const q = useSubscription();
  if (q.isPending) return <PageLoader />;
  if (q.data && !q.data.active) return <><PlanScreen d={q.data} /><DialogHost /></>;
  return <RouterProvider router={router} />;
}
