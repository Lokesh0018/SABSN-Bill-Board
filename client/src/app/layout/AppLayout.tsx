import { useEffect } from 'react';
import { toast } from '@/lib/notify';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { PlanBanner } from '@/features/subscription/SubscriptionSection';
import { WifiOff } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { BottomNav } from './BottomNav';
import { DialogHost } from '../DialogHost';
import { useOnline } from '@/hooks/useOnline';

export function AppLayout() {
  const online = useOnline();
  const { pathname } = useLocation();
  // Ctrl+P outside an open bill: the screen itself is not printable (it would come out blank) — say how to print instead.
  // An open bill catches Ctrl+P first and prints itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p' && !e.defaultPrevented) {
        e.preventDefault();
        toast('To print a bill, open it (or tap the printer button in the list) and press Print.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="flex h-dvh overflow-hidden md:gap-3 md:p-3">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-brand-800 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col md:gap-3">
        <Topbar />
        {!online && (
          <div className="flex items-center gap-2 bg-ink px-4 py-1.5 text-[12.5px] font-medium text-white md:rounded-2xl">
            <WifiOff className="size-3.5" /> No internet · reconnect to save the bill
          </div>
        )}
        <main id="main" className={cn('relative min-h-0 flex-1 overflow-y-auto pb-[calc(64px+env(safe-area-inset-bottom))] md:rounded-[28px] md:bg-panel md:pb-0',
          'no-scrollbar', pathname === '/bill' && 'lg:overflow-hidden')}>   {/* every page scrolls without a visible bar; New Bill fits the screen on desktop */}
          <PlanBanner />
          <Outlet />
        </main>
        <BottomNav />
      </div>
      <DialogHost />
      <ScrollRestoration />
    </div>
  );
}

/** Standard page container */
export function Page({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  // same frame as the dashboard: wide, roomy, 20px between blocks
  return <div className={`mx-auto flex w-full flex-col gap-5 px-4 py-5 md:px-7 md:py-7 ${wide ? 'max-w-[1400px]' : 'max-w-[1280px]'}`}>{children}</div>;
}
