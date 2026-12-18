import { Suspense, lazy, useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { useSession } from '@/stores/session';
import { preloadEverydayPages, router } from './router';
import { wireApiEvents } from './wireApiEvents';
import { PageLoader } from '@/components/ui';
import { BillingDisallowedScreen, PlanScreen, StaffPlanLockedScreen } from '@/features/subscription/SubscriptionSection';
import { useSubscription, useSubscriptionEvents } from '@/features/subscription/queries';
import { DialogHost } from './DialogHost';

const AdminRoot = lazy(() => import('@/features/admin/AdminDashboard').then(m => ({ default: m.AdminRoot })));
const AuthGate = lazy(() => import('@/features/auth/AuthGate').then(m => ({ default: m.AuthGate })));

wireApiEvents();

function isAdminRoute() {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const p = window.location.pathname;
  const rel = base && p.startsWith(base) ? p.slice(base.length) || '/' : p;
  return rel === '/admin' || rel.startsWith('/admin/');
}

export function App() {
  if (isAdminRoute()) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-panel p-6"><PageLoader label="Loading Admin Portal…" /></div>}>
        <AdminRoot />
      </Suspense>
    );
  }
  return <ShopApp />;
}

function ShopApp() {
  const phase = useSession(s => s.phase);
  const boot = useSession(s => s.boot);
  useEffect(() => { boot(); }, [boot]);
  useEffect(() => { if (phase === 'app') preloadEverydayPages(); }, [phase]);   // Dashboard, New Bill, Bills ready before they are opened

  if (phase !== 'app') {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-panel p-6"><PageLoader /></div>}>
        <AuthGate />
      </Suspense>
    );
  }
  return <PlanGate />;
}

/**
 * After login: no active plan = the plan screen only (the server refuses every feature until then too).
 * If the plan status cannot be loaded, the app opens and the server's own check still applies.
 */
function PlanGate() {
  const user = useSession(s => s.user);
  const q = useSubscription();
  useSubscriptionEvents(q.data?.expires_at, q.data?.active);
  if (q.isPending) return <PageLoader />;
  if (q.data && !q.data.active) {
    return (
      <>
        {user?.role === 'owner' ? <PlanScreen d={q.data} /> : <StaffPlanLockedScreen d={q.data} />}
        <DialogHost />
      </>
    );
  }
  if (user && user.billing_allowed === false) return <><BillingDisallowedScreen /><DialogHost /></>;
  return <RouterProvider router={router} />;
}
