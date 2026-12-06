import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { useSession } from '@/stores/session';
import { router } from './router';
import { wireApiEvents } from './wireApiEvents';
import { AuthGate } from '@/features/auth/AuthGate';

wireApiEvents();

export function App() {
  const phase = useSession(s => s.phase);
  const boot = useSession(s => s.boot);
  useEffect(() => { boot(); }, [boot]);

  if (phase !== 'app') return <AuthGate />;
  return <RouterProvider router={router} />;
}
