import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Bell, CheckCheck, IndianRupee, KeyRound, LayoutDashboard, LogOut, QrCode, Radio, RefreshCw, ShieldCheck, SlidersHorizontal, Users,
} from 'lucide-react';
import { DialogHost } from '@/app/DialogHost';
import { apiUrl } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { ErrorState, PageLoader, Pill } from '@/components/ui';
import { ShopMark } from '@/features/print/ShopMark';
import { cn } from '@/lib/cn';
import { errorText, toast } from '@/lib/notify';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import { AdminLoginPage, AdminSetupPage } from './AdminAuth';
import { useAdminSession } from './adminStore';
import { AdminOverviewTab, type AdminTab } from './AdminOverviewTab';
import { AdminPaymentsTab } from './AdminPaymentsTab';
import { AdminUpiPlansTab } from './AdminUpiPlansTab';
import { AdminAccessTab } from './AdminAccessTab';
import { AdminUsersTab } from './AdminUsersTab';
import { adminMarkNotifRead, useAdminNotifications, useAdminOverview } from './queries';

const NAV_TABS: { id: AdminTab; label: string; subtitle: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', subtitle: 'Executive dashboards, KPIs, and live shop telemetry', icon: LayoutDashboard },
  { id: 'payments', label: 'Verifications', subtitle: 'UTR inspection, UPI approval queue, cancel & reverify', icon: ShieldCheck },
  { id: 'users', label: 'Users', subtitle: 'Shop accounts, billing permissions & password resets', icon: Users },
  { id: 'upi', label: 'UPI & Plans', subtitle: 'Admin UPI QR identity and subscription tiers', icon: QrCode },
  { id: 'access', label: 'Access & Logs', subtitle: 'Manual access overrides, devices & audit logs', icon: SlidersHorizontal },
];

export function AdminRoot() {
  const phase = useAdminSession(s => s.phase);
  const notice = useAdminSession(s => s.notice);
  const boot = useAdminSession(s => s.boot);

  useEffect(() => { boot(); }, [boot]);

  if (phase === 'loading') return <div className="min-h-dvh bg-panel p-6"><PageLoader label="Loading Admin Portal…" /></div>;
  if (phase === 'error') return <div className="mx-auto max-w-md p-6"><ErrorState message={notice || 'Could not reach server'} onRetry={boot} /></div>;
  if (phase === 'setup') return <><AdminSetupPage /><DialogHost /></>;
  if (phase === 'login') return <><AdminLoginPage /><DialogHost /></>;
  return <><AdminShell /><DialogHost /></>;
}

function AdminShell() {
  const admin = useAdminSession(s => s.admin);
  const logout = useAdminSession(s => s.logout);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [bellOpen, setBellOpen] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  const overview = useAdminOverview();
  const notifs = useAdminNotifications();

  const unread = notifs.data?.unread_count ?? overview.data?.stats.unread_notifications ?? 0;
  const pending = notifs.data?.pending_count ?? overview.data?.stats.pending_count ?? 0;
  const pendingResets = notifs.data?.pending_resets ?? overview.data?.stats.pending_resets ?? 0;
  const sub = overview.data?.subscription;
  const currentNav = NAV_TABS.find(t => t.id === tab) ?? NAV_TABS[0];

  // Real-time SSE stream: refreshes notifications, verification queue & reset requests instantly
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(apiUrl('admin/events'), { withCredentials: true });
    const onOpen = () => setLiveConnected(true);
    const onError = () => setLiveConnected(false);
    const onUpdate = (ev: MessageEvent) => {
      setLiveConnected(true);
      let data: { type?: string } = {};
      try { data = JSON.parse(ev.data || '{}'); } catch { /* ignore */ }
      if (data.type === 'payment_notify') toast('New UPI payment notification received! Ready for verification.');
      else if (data.type === 'password_reset_request') toast('New password reset request received! Check Users.');
      queryClient.invalidateQueries({ queryKey: ['admin'] });
    };
    es.addEventListener('open', onOpen);
    es.addEventListener('error', onError);
    es.addEventListener('update', onUpdate);
    return () => {
      es.removeEventListener('open', onOpen);
      es.removeEventListener('error', onError);
      es.removeEventListener('update', onUpdate);
      es.close();
    };
  }, []);

  // Close bell popover on outside click or Escape
  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBellOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [bellOpen]);

  return (
    <div className="flex h-dvh overflow-hidden md:gap-3 md:p-3">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[88px] shrink-0 flex-col rounded-[28px] bg-panel md:flex lg:w-[256px]">
        <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-5 md:justify-center lg:justify-start lg:px-6">
          <ShopMark size="md" />
          <div className="hidden min-w-0 lg:block">
            <div className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink">SABSN Admin</div>
            <div className="text-[11.5px] font-medium text-ink-3">Control Center</div>
          </div>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 lg:px-4" aria-label="Admin navigation">
          <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[.14em] text-ink-3/80 md:hidden lg:block">Admin</div>
          <div className="flex flex-col gap-0.5">
            {NAV_TABS.map(item => {
              const Icon = item.icon;
              const isActive = tab === item.id;
              const badge = item.id === 'payments' ? pending : item.id === 'users' ? pendingResets : 0;
              return (
                <button key={item.id} type="button" onClick={() => setTab(item.id)}
                  className={cn(
                    'group relative flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-[14px] transition-colors duration-150',
                    'md:flex-col md:justify-center md:gap-1 md:px-1 md:py-2 md:text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-[14px]',
                    isActive ? 'bg-white font-bold text-ink shadow-sm' : 'font-medium text-ink-3 hover:bg-white/80 hover:text-ink',
                  )}>
                  {isActive && <span aria-hidden className="absolute -left-3 top-2 bottom-2 w-1.5 rounded-r-full bg-brand-700 md:-left-2.5 lg:-left-4" />}
                  <Icon className={cn('size-[19px] shrink-0 transition-colors', isActive ? 'text-brand-700' : 'text-ink-3 group-hover:text-ink-2')} strokeWidth={isActive ? 2.2 : 1.9} />
                  <span className="truncate">{item.label}</span>
                  {badge > 0 && (
                    <b className="tnum ml-auto grid h-5 min-w-6 place-items-center rounded-md bg-warn px-1.5 text-[10.5px] font-bold text-white md:absolute md:right-1 md:top-1 md:ml-0 lg:static lg:ml-auto">
                      {badge > 99 ? '99+' : badge}
                    </b>
                  )}
                </button>
              );
            })}
          </div>

          <div className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-[.14em] text-ink-3/80 md:hidden lg:block">System</div>
          <div className="flex flex-col gap-0.5">
            <a href="/"
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-medium text-ink-3 transition-colors duration-150 hover:bg-white/80 hover:text-ink md:flex-col md:justify-center md:gap-1 md:px-1 md:py-2 md:text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-[14px]">
              <ArrowLeft className="size-[19px] shrink-0" strokeWidth={1.9} aria-hidden />
              <span className="truncate">Billing App</span>
            </a>
            <button type="button" onClick={logout}
              className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-[14px] font-medium text-ink-3 transition-colors duration-150 hover:bg-white/80 hover:text-danger md:flex-col md:justify-center md:gap-1 md:px-1 md:py-2 md:text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-0 lg:text-[14px]">
              <LogOut className="size-[19px] shrink-0" strokeWidth={1.9} aria-hidden />
              <span>Log out</span>
            </button>
          </div>
        </nav>

        {/* Bottom quick card: Live Subscription + Verification Queue */}
        <div className="m-3 hidden shrink-0 overflow-hidden rounded-[22px] bg-hero p-4 text-white shadow-hero lg:block">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[.12em] text-white/70">Plan Status</span>
            <span className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold',
              sub?.active ? 'bg-leaf-500/25 text-leaf-200' : 'bg-white/15 text-white/85',
            )}>
              <span className={cn('size-1.5 rounded-full', sub?.active ? 'bg-leaf-300' : 'bg-amber-300')} aria-hidden />
              {sub?.active ? `${sub.days_left ?? 0}d left` : 'Locked'}
            </span>
          </div>
          <div className="mt-2.5 text-[11px] font-semibold uppercase tracking-[.12em] text-white/65">Verification Queue</div>
          <div className="tnum mt-0.5 text-[23px] font-bold leading-tight">{pending} pending</div>
          <p className="mt-1 text-[11.5px] leading-snug text-white/75">
            {pending > 0 ? 'Verify UTRs and approve shop access.' : 'All submitted payments reviewed.'}
          </p>
          <button type="button" onClick={() => setTab('payments')}
            className="mt-3 h-9 w-full cursor-pointer rounded-full bg-[#2E8A5B] text-[12.5px] font-semibold text-white transition-colors hover:bg-[#349a66]">
            {pending > 0 ? 'Review Queue' : 'Open Verifications'}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col md:gap-3">
        {/* Topbar */}
        <header className="z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-3 backdrop-blur-md md:h-[76px] md:rounded-[28px] md:border-0 md:bg-panel md:px-6 md:backdrop-blur-none">
          <div className="md:hidden"><ShopMark size="sm" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <span className="truncate text-[16px] font-extrabold text-ink md:text-[18px]">
                {currentNav.label}
              </span>
              <span className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold sm:inline-flex',
                liveConnected ? 'border-ok/25 bg-ok-soft text-ok' : 'border-line bg-white text-ink-3',
              )}>
                <Radio className={cn('size-3', liveConnected && 'animate-pulse')} aria-hidden />
                {liveConnected ? 'Live Sync' : 'Auto Refresh'}
              </span>
            </div>
            <p className="hidden truncate text-[12px] text-ink-3 md:block">{currentNav.subtitle}</p>
          </div>

          <button type="button" onClick={() => { overview.refetch(); notifs.refetch(); toast('Dashboard refreshed'); }}
            aria-label="Refresh dashboard"
            className="grid size-10 cursor-pointer place-items-center rounded-full bg-white text-ink-2 shadow-sm ring-1 ring-line-soft transition-colors hover:text-ink">
            <RefreshCw className={cn('size-4', overview.isFetching && 'animate-spin')} aria-hidden />
          </button>

          {/* Notification Bell Popover */}
          <div ref={bellRef} className="relative">
            <button type="button" onClick={() => setBellOpen(o => !o)} aria-label="Notifications"
              className="relative grid size-10 cursor-pointer place-items-center rounded-full bg-white text-ink-2 shadow-sm ring-1 ring-line-soft transition-colors hover:text-ink">
              <Bell className="size-4.5" aria-hidden />
              {unread > 0 && (
                <span className="tnum absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 top-12 z-40 w-[340px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-line bg-white shadow-pop">
                <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
                  <div className="flex items-center gap-2">
                    <b className="text-[14px] text-ink">Notifications</b>
                    {unread > 0 && <Pill tone="warn">{unread} new</Pill>}
                  </div>
                  {unread > 0 && (
                    <button type="button" onClick={() => adminMarkNotifRead({ all: true })}
                      className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-semibold text-brand-800 hover:underline">
                      <CheckCheck className="size-3.5" /> Read all
                    </button>
                  )}
                </div>
                <div className="max-h-[340px] divide-y divide-line-soft overflow-y-auto scroll-thin">
                  {!(notifs.data?.notifications.length) ? (
                    <div className="px-4 py-8 text-center text-[12.5px] text-ink-3">No notifications yet</div>
                  ) : (
                    notifs.data.notifications.slice(0, 15).map(n => {
                      const isReset = !!n.reset_id;
                      const isPay = !!n.payment_id;
                      return (
                        <button key={n.id} type="button"
                          onClick={() => {
                            if (!n.is_read) adminMarkNotifRead({ id: n.id });
                            if (n.reset_id) setTab('users');
                            else if (n.payment_id) setTab('payments');
                            setBellOpen(false);
                          }}
                          className={cn('flex w-full cursor-pointer items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-soft', !n.is_read && 'bg-brand-50/50')}>
                          <span className={cn(
                            'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full',
                            isReset ? 'bg-warn-soft text-warn' : isPay ? 'bg-ok-soft text-ok' : 'bg-brand-50 text-brand-700',
                          )} aria-hidden>
                            {isReset ? <KeyRound className="size-3.5" /> : isPay ? <IndianRupee className="size-3.5" /> : <Bell className="size-3.5" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {!n.is_read && <span className="size-2 shrink-0 rounded-full bg-brand-700" />}
                              <b className="truncate text-[12.5px] text-ink">{n.title}</b>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[11.5px] text-ink-2">{n.message}</p>
                            <div className="mt-1 text-[10.5px] text-ink-3">{formatDateTime(n.created_at)}</div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Admin Avatar */}
          <div className="hidden items-center gap-2.5 rounded-full bg-white py-1 pl-1 pr-3 shadow-sm ring-1 ring-line-soft sm:flex">
            <span aria-hidden className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-leaf-400 to-brand-700 text-[13px] font-bold text-white">
              {(admin?.name || 'A').charAt(0).toUpperCase()}
            </span>
            <div className="hidden leading-tight lg:block">
              <div className="max-w-[140px] truncate text-[13px] font-bold text-ink">{admin?.name}</div>
              <div className="max-w-[140px] truncate text-[11px] text-ink-3">{admin?.email}</div>
            </div>
          </div>

          <button type="button" onClick={logout} aria-label="Log out"
            className="grid size-10 cursor-pointer place-items-center rounded-full bg-white text-ink-2 shadow-sm ring-1 ring-line-soft hover:text-danger md:hidden">
            <LogOut className="size-4" aria-hidden />
          </button>
        </header>

        {/* Scrollable Content */}
        <main className="relative min-h-0 flex-1 overflow-y-auto pb-[calc(64px+env(safe-area-inset-bottom))] md:rounded-[28px] md:bg-panel md:pb-0 no-scrollbar">
          <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-6">
            {overview.isPending ? (
              <PageLoader label="Loading admin overview…" />
            ) : overview.isError || !overview.data ? (
              <ErrorState message={overview.error ? errorText(overview.error) : 'Could not load admin overview'} onRetry={() => overview.refetch()} />
            ) : (
              <>
                {tab === 'overview' && <AdminOverviewTab overview={overview.data} onTab={setTab} />}
                {tab === 'payments' && <AdminPaymentsTab overview={overview.data} />}
                {tab === 'users' && <AdminUsersTab planActive={overview.data.subscription.active} plans={overview.data.plans} />}
                {tab === 'upi' && <AdminUpiPlansTab overview={overview.data} />}
                {tab === 'access' && <AdminAccessTab overview={overview.data} />}
              </>
            )}
          </div>
        </main>

        {/* Mobile Bottom Tabs */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-line bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden" aria-label="Admin tabs">
          {NAV_TABS.map(item => {
            const Icon = item.icon;
            const on = tab === item.id;
            const badge = item.id === 'payments' ? pending : item.id === 'users' ? pendingResets : 0;
            return (
              <button key={item.id} type="button" onClick={() => setTab(item.id)}
                className={cn('relative flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 py-1 text-[11px]',
                  on ? 'font-bold text-brand-800' : 'font-medium text-ink-3')}>
                <Icon className="size-5" aria-hidden />
                <span className="truncate">{item.label}</span>
                {badge > 0 && (
                  <span className="tnum absolute right-3 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 text-[9.5px] font-bold text-white">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
