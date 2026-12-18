import { useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, Bell, Check, CheckCircle2, Clock4, Copy, Crown,
  IndianRupee, KeyRound, Laptop, Lock, QrCode, ShieldAlert, ShieldCheck, Store, Users, XCircle,
} from 'lucide-react';
import { Button, Empty, PageHeader, Pill } from '@/components/ui';
import { cn } from '@/lib/cn';
import { MONTHS, WEEKDAYS, rs } from '@/lib/format';
import { toast } from '@/lib/notify';
import { SeriesTable, ViewToggle, type Point } from '@/features/reports/charts';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import {
  AdminDonutChart, AdminMeterBar, AdminSparkline, AdminTimeSeriesChart, type AdminChartTone,
} from './AdminCharts';
import { openApproveDialog, openRejectDialog } from './AdminPaymentsTab';
import { adminMarkNotifRead, type AdminOverview } from './queries';

export type AdminTab = 'overview' | 'payments' | 'users' | 'upi' | 'access';

const shortDay = (p: Point) => {
  const dt = new Date(`${String(p.k)}T00:00`);
  if (Number.isNaN(dt.getTime())) return String(p.k);
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
};

const fullDay = (p: Point, full?: boolean) => {
  const dt = new Date(`${String(p.k)}T00:00`);
  if (Number.isNaN(dt.getTime())) return String(p.k);
  return full ? `${WEEKDAYS[dt.getDay()]}, ${dt.getDate()} ${MONTHS[dt.getMonth()]}` : `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
};

export function AdminOverviewTab({ overview: d, onTab }: { overview: AdminOverview; onTab: (t: AdminTab) => void }) {
  const { subscription: sub, stats, shop, upi, analytics } = d;
  const [graphMode, setGraphMode] = useState<'revenue' | 'submissions' | 'trend' | 'security'>('revenue');
  const [graphView, setGraphView] = useState<'chart' | 'table'>('chart');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);

  const statusLabel = sub.state === 'active' ? 'Active' : sub.state === 'ending' ? 'Ending Soon' : sub.state === 'ended' ? 'Expired (Locked)' : 'Not Activated';

  const upiRevPoints = useMemo<Point[]>(() => (analytics?.upi_revenue_trend || []).map(pt => ({ k: pt.k, t: pt.t, n: pt.n })), [analytics]);
  const upiSubPoints = useMemo<Point[]>(() => (analytics?.upi_submission_trend || []).map(pt => ({ k: pt.k, t: pt.t, n: pt.n })), [analytics]);
  const secPoints = useMemo<Point[]>(() => (analytics?.admin_activity_trend || []).map(pt => ({ k: pt.k, t: pt.t, n: pt.n })), [analytics]);

  const activePoints = graphMode === 'submissions' ? upiSubPoints : graphMode === 'security' ? secPoints : upiRevPoints;
  const todayK = activePoints[activePoints.length - 1]?.k;

  const rev14d = useMemo(() => upiRevPoints.reduce((a, p) => a + p.t, 0), [upiRevPoints]);
  const rev14dCount = useMemo(() => upiRevPoints.reduce((a, p) => a + p.n, 0), [upiRevPoints]);
  const sub14dCount = useMemo(() => upiSubPoints.reduce((a, p) => a + p.n, 0), [upiSubPoints]);
  const sec14dCount = useMemo(() => secPoints.reduce((a, p) => a + p.n, 0), [secPoints]);

  const totalSubmissions = stats.approved_count + stats.pending_count + stats.rejected_count + (stats.cancelled_count ?? 0);
  const approvalRate = totalSubmissions > 0 ? Math.round((stats.approved_count / totalSubmissions) * 100) : 0;

  // Progress bar for active subscription period (uses server-computed sub.hours_left)
  const planProgressPct = useMemo(() => {
    if (!sub.active || !sub.started_at || !sub.expires_at) return 0;
    const s = new Date(sub.started_at.replace(' ', 'T')).getTime();
    const e = new Date(sub.expires_at.replace(' ', 'T')).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 100;
    const totalHours = Math.max(1, (e - s) / 3_600_000);
    return Math.max(4, Math.min(100, Math.round((sub.hours_left / totalHours) * 100)));
  }, [sub.active, sub.started_at, sub.expires_at, sub.hours_left]);

  const planTierRows = analytics?.plan_breakdown || [];
  const maxTierMetric = Math.max(1, ...planTierRows.map(p => p.approved_amount), ...planTierRows.map(p => p.submissions));

  const usersTotal = shop.users_total ?? 0;
  const usersAllowed = shop.users_allowed ?? 0;
  const usersDisallowed = shop.users_disallowed ?? Math.max(0, usersTotal - usersAllowed);
  const usersDisabled = shop.users_disabled ?? 0;
  const usersHealthy = shop.users_plan_healthy ?? 0;
  const usersExpiring = shop.users_expiring_soon ?? 0;
  const usersExpired = shop.users_expired ?? 0;
  const usersNoPlan = shop.users_no_plan ?? 0;

  const loginOk = analytics?.login_security.success_14d ?? 0;
  const loginFail = analytics?.login_security.failed_14d ?? 0;
  const resets = analytics?.reset_breakdown ?? { pending: stats.pending_resets ?? 0, resolved: 0, dismissed: 0 };

  const chartTone: AdminChartTone = graphMode === 'submissions' ? 'amber' : graphMode === 'security' ? 'info' : 'emerald';

  const copyUtr = async (id: number, utr: string) => {
    try {
      await navigator.clipboard.writeText(utr);
      setCopiedId(id);
      toast.success('UTR copied');
      setTimeout(() => setCopiedId(null), 1500);
    } catch { /* ignore */ }
  };

  const copyAdminUpi = async () => {
    if (!upi.upi_id) return;
    try {
      await navigator.clipboard.writeText(upi.upi_id);
      setCopiedUpi(true);
      toast.success('Admin UPI ID copied');
      setTimeout(() => setCopiedUpi(false), 1500);
    } catch { /* ignore */ }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin Control Center"
        subtitle={`UPI verification telemetry, subscription packages, user permissions, and security controls for ${shop.shop_name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={<Users className="size-4" />} onClick={() => onTab('users')}>
              Users ({usersAllowed}/{usersTotal})
            </Button>
            <Button variant="primary" icon={<QrCode className="size-4" />} onClick={() => onTab('upi')}>
              {upi.configured ? 'UPI & Packages' : 'Configure UPI ID'}
            </Button>
          </div>
        }
      />

      {/* Priority Action Alerts */}
      <div className="space-y-2.5">
        {!upi.configured && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3.5 text-[13px] text-warn">
            <AlertTriangle className="size-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <b className="block text-ink">UPI ID is not configured yet</b>
              <span>Set your Admin UPI ID so the billboard user can scan &amp; pay and submit verification requests.</span>
            </div>
            <Button variant="primary" size="sm" onClick={() => onTab('upi')}>Set UPI ID</Button>
          </div>
        )}

        {stats.pending_count > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-500/30 bg-brand-50 px-4 py-3.5 text-[13px] text-brand-900">
            <Bell className="size-5 shrink-0 text-brand-700" aria-hidden />
            <div className="min-w-0 flex-1">
              <b className="block text-[14px] text-ink">
                {stats.pending_count} UPI {stats.pending_count === 1 ? 'payment' : 'payments'} waiting for verification ({rs(stats.pending_amount)})
              </b>
              <span className="text-ink-2">Confirm the UTR in your UPI statement and approve to start the package timer.</span>
            </div>
            <Button variant="primary" size="sm" onClick={() => onTab('payments')}>Review Queue</Button>
          </div>
        )}

        {(stats.pending_resets ?? 0) > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn/30 bg-[#FFF8EB] px-4 py-3.5 text-[13px] text-warn">
            <KeyRound className="size-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <b className="block text-[14px] text-ink">
                {stats.pending_resets} password reset {stats.pending_resets === 1 ? 'request' : 'requests'} from users
              </b>
              <span className="text-ink-2">Open Users to review their message and generate a new password.</span>
            </div>
            <Button variant="primary" size="sm" onClick={() => onTab('users')}>Open Users</Button>
          </div>
        )}

        {(usersExpiring > 0 || usersExpired > 0) && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-info/25 bg-info-soft/60 px-4 py-3 text-[13px] text-info">
            <Clock4 className="size-4.5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1 text-ink-2">
              <b className="text-ink">User Plan Attention:</b>{' '}
              {usersExpired > 0 && <span><b>{usersExpired}</b> expired</span>}
              {usersExpired > 0 && usersExpiring > 0 && ' · '}
              {usersExpiring > 0 && <span><b>{usersExpiring}</b> expiring within 7 days</span>}
            </div>
            <Button variant="secondary" size="sm" onClick={() => onTab('users')}>Inspect Users</Button>
          </div>
        )}
      </div>

      {/* 4 Executive Admin KPI Cards with Inline Sparklines */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {/* Hero Subscription Card */}
        <div className="flex min-w-0 flex-col justify-between rounded-[24px] bg-hero p-5 text-white shadow-hero">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[12.5px] font-semibold text-white/80">Application Access</span>
              <b className="mt-1.5 block text-[24px] font-extrabold leading-tight tracking-tight text-white">{statusLabel}</b>
            </div>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15 text-white" aria-hidden>
              <ShieldCheck className="size-5" />
            </span>
          </div>

          <div className="mt-4 space-y-2">
            {sub.active ? (
              <>
                <div className="flex items-center justify-between text-[11.5px] text-white/80">
                  <span>{sub.plan ? `${sub.plan.charAt(0).toUpperCase() + sub.plan.slice(1)} tier` : 'Active window'}</span>
                  <b className="tnum text-leaf-200">{sub.days_left} {sub.days_left === 1 ? 'day' : 'days'} left</b>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full rounded-full bg-gradient-to-r from-leaf-300 to-leaf-400 transition-all duration-500" style={{ width: `${planProgressPct}%` }} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-white/70">
                  <span className="truncate">Expires {formatDateTime(sub.expires_at)}</span>
                  <button type="button" onClick={() => onTab('access')} className="shrink-0 cursor-pointer font-semibold text-leaf-200 hover:underline">
                    Manage →
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-2 pt-2 text-[11.5px] text-white/75">
                <span className="truncate">
                  {sub.state === 'ended' ? `Expired ${formatDateTime(sub.expires_at)}` : 'Awaiting first verified payment'}
                </span>
                <button type="button" onClick={() => onTab('access')} className="shrink-0 cursor-pointer font-semibold text-leaf-200 hover:underline">
                  Grant →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Verified UPI Revenue KPI + Sparkline */}
        <div className="card flex min-w-0 flex-col justify-between p-4 md:p-5">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">Verified UPI Revenue</span>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ok/10 text-ok" aria-hidden>
              <IndianRupee className="size-4" />
            </span>
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            <b className="tnum truncate text-[24px] font-bold leading-tight tracking-tight text-ink md:text-[26px]">
              {rs(stats.approved_amount)}
            </b>
            <AdminSparkline values={upiRevPoints.map(p => p.t)} stroke="#1E7F4F" fill="#1E7F4F" />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-ink-3">
            <span className="font-semibold text-ok">{approvalRate}% approval</span>
            <span>· {stats.approved_count} verified</span>
          </div>
        </div>

        {/* Verification Queue KPI + Sparkline */}
        <div className="card flex min-w-0 flex-col justify-between p-4 md:p-5">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">Verification Queue</span>
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', stats.pending_count > 0 ? 'bg-warn/10 text-warn' : 'bg-ok/10 text-ok')} aria-hidden>
              <Clock4 className="size-4" />
            </span>
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            <b className="tnum truncate text-[24px] font-bold leading-tight tracking-tight text-ink md:text-[26px]">
              {stats.pending_count} pending
            </b>
            <AdminSparkline values={upiSubPoints.map(p => p.n)} stroke="#D97706" fill="#D97706" />
          </div>
          <div className="mt-1.5 truncate text-[11.5px] text-ink-3">
            {stats.pending_count > 0 ? `${rs(stats.pending_amount)} awaiting UTR check` : `${totalSubmissions} total submissions reviewed`}
          </div>
        </div>

        {/* User Billing Access KPI + Sparkline */}
        <div className="card flex min-w-0 flex-col justify-between p-4 md:p-5">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">User Billing Access</span>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-info/10 text-info" aria-hidden>
              <Users className="size-4" />
            </span>
          </div>
          <div className="mt-2 flex items-end justify-between gap-2">
            <b className="tnum truncate text-[24px] font-bold leading-tight tracking-tight text-ink md:text-[26px]">
              {usersAllowed} / {usersTotal}
            </b>
            <AdminSparkline values={secPoints.map(p => p.n)} stroke="#2563B8" fill="#2563B8" />
          </div>
          <div className="mt-1.5 truncate text-[11.5px] text-ink-3">
            {usersDisallowed} disallowed · {resets.pending} reset requests
          </div>
        </div>
      </div>

      {/* Analytics Dashboards Row 1: Primary Time-Series Chart + Verification Donut & Tier Breakdown */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Dashboard 1: Enhanced UPI Collections, Submissions & Audit Graph */}
        <section className="card flex min-w-0 flex-col p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-bold tracking-tight text-ink">
                  {graphMode === 'security' ? 'Admin & Security Events' : 'UPI Collections & Verifications'}
                </h2>
                <Pill tone={graphMode === 'submissions' ? 'warn' : graphMode === 'security' ? 'info' : 'brand'}>
                  14-day telemetry
                </Pill>
              </div>
              <p className="mt-0.5 text-[12.5px] text-ink-3">
                {graphMode === 'security'
                  ? 'Daily administrative actions, access changes, and authentication audits.'
                  : 'Daily Admin UPI subscription approvals, UTR submissions, and revenue trend.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label="Admin chart dataset" className="inline-flex flex-wrap rounded-xl border border-line-soft bg-panel p-0.5 text-[12px] font-semibold">
                {([
                  ['revenue', 'Verified ₹'],
                  ['submissions', 'Submissions #'],
                  ['trend', 'Revenue Trend'],
                  ['security', 'Audit Events #'],
                ] as const).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={graphMode === key}
                    onClick={() => { setGraphMode(key); setGraphView('chart'); }}
                    className={cn(
                      'min-h-8 cursor-pointer rounded-lg px-2.5 transition-all duration-150',
                      graphMode === key && graphView === 'chart'
                        ? 'bg-white text-ink shadow-sm'
                        : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <ViewToggle value={graphView} onChange={setGraphView} />
            </div>
          </div>

          {/* Admin Headline Telemetry Strip */}
          <div className="mt-4 grid grid-cols-3 gap-2.5 rounded-2xl border border-line-soft bg-gradient-to-br from-soft to-panel/80 p-3.5">
            <div className="border-r border-line-soft pr-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">Verified Today</div>
              <div className="tnum mt-0.5 text-[17px] font-extrabold text-ink">{rs(analytics?.today_approved_amount ?? 0)}</div>
              <div className="tnum mt-0.5 text-[11px] text-ink-3">
                {analytics?.today_approved_count ?? 0} approved · {analytics?.today_submissions ?? 0} submitted
              </div>
            </div>
            <div className="border-r border-line-soft px-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">Verified This Month</div>
              <div className="tnum mt-0.5 text-[17px] font-extrabold text-ink">{rs(analytics?.month_approved_amount ?? 0)}</div>
              <div className="tnum mt-0.5 text-[11px] text-ink-3">{analytics?.month_approved_count ?? 0} approvals this month</div>
            </div>
            <div className="pl-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                {graphMode === 'security' ? '14d Audit Trail' : graphMode === 'submissions' ? '14d Submissions' : '14d UPI Revenue'}
              </div>
              <div className="tnum mt-0.5 text-[17px] font-extrabold text-ink">
                {graphMode === 'security'
                  ? `${sec14dCount} events`
                  : graphMode === 'submissions'
                    ? `${sub14dCount} UTRs`
                    : rs(rev14d)}
              </div>
              <div className="tnum mt-0.5 text-[11px] text-ink-3">
                {graphMode === 'security' ? `${loginOk} ok · ${loginFail} failed logins` : `${rev14dCount} approved in 14d`}
              </div>
            </div>
          </div>

          {/* Chart / Table Body */}
          <div className="mt-4 rounded-2xl border border-line-soft/80 bg-white p-3 sm:p-4">
            {activePoints.length === 0 ? (
              <Empty icon={<Activity className="size-5" />} title="No admin chart activity yet"
                children="UPI verifications and admin actions over the last 14 days will display here." />
            ) : graphView === 'table' ? (
              <SeriesTable
                points={activePoints}
                label={p => fullDay(p, true)}
                unit={graphMode === 'security' ? 'Events' : 'Payments'}
              />
            ) : (
              <AdminTimeSeriesChart
                points={activePoints}
                mode={graphMode === 'trend' ? 'area' : 'bar'}
                measure={graphMode === 'submissions' || graphMode === 'security' ? 'count' : 'money'}
                tone={chartTone}
                unit={graphMode === 'security' ? 'event' : 'payment'}
                highlight={todayK}
                label={fullDay}
                tick={shortDay}
              />
            )}
          </div>

          {/* UPI Verification Pipeline Donut Graph */}
          <div className="mt-5 border-t border-line-soft pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14.5px] font-bold text-ink">UPI Verification Pipeline</h3>
                <p className="text-[12px] text-ink-3">Interactive breakdown by verification outcome — click any slice to open queue.</p>
              </div>
              <button type="button" onClick={() => onTab('payments')}
                className="cursor-pointer rounded-full border border-brand-700/40 px-3 py-1 text-[12px] font-semibold text-brand-800 transition-colors hover:bg-brand-50">
                Manage Queue →
              </button>
            </div>

            <AdminDonutChart
              centerValue={`${approvalRate}%`}
              centerLabel={`${totalSubmissions} total UTRs`}
              onSelect={() => onTab('payments')}
              segments={[
                { key: 'approved', label: 'Approved', value: stats.approved_count, amount: stats.approved_amount, color: '#1E7F4F' },
                { key: 'pending', label: 'Pending', value: stats.pending_count, amount: stats.pending_amount, color: '#D97706' },
                { key: 'rejected', label: 'Rejected', value: stats.rejected_count, amount: stats.rejected_amount ?? 0, color: '#C2362B' },
                { key: 'cancelled', label: 'Cancelled', value: stats.cancelled_count ?? 0, amount: stats.cancelled_amount ?? 0, color: '#8C6248' },
              ]}
            />
          </div>
        </section>

        {/* Dashboard 2: Package Tier Bars + User Plan Window Donut + Security Pulse */}
        <section className="card flex min-w-0 flex-col justify-between p-5 md:p-6">
          <div className="space-y-5">
            {/* Subscription Package Tier Revenue Graph */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown className="size-4 text-brand-700" aria-hidden />
                  <h2 className="text-[16px] font-bold tracking-tight text-ink">Package Tier Performance</h2>
                </div>
                <button type="button" onClick={() => onTab('upi')} className="cursor-pointer text-[12px] font-semibold text-brand-800 hover:underline">
                  Edit plans →
                </button>
              </div>
              <p className="mt-0.5 text-[12px] text-ink-3">Verified subscription collections across Monthly, Quarterly &amp; Yearly tiers.</p>

              <div className="mt-3 space-y-1">
                {planTierRows.map(tier => (
                  <AdminMeterBar
                    key={tier.id}
                    label={tier.label}
                    rightText={rs(tier.approved_amount)}
                    subText={`${tier.approved_count}/${tier.submissions} verified`}
                    value={tier.approved_amount > 0 ? tier.approved_amount : tier.submissions}
                    max={maxTierMetric}
                    colorFrom={tier.id === 'yearly' ? '#187A53' : tier.id === 'quarterly' ? '#2E8A5B' : '#88BB55'}
                    colorTo={tier.id === 'yearly' ? '#044634' : tier.id === 'quarterly' ? '#0B6646' : '#4F7A2C'}
                  />
                ))}
              </div>
            </div>

            {/* User Plan & Permission Ring Chart */}
            <div className="border-t border-line-soft pt-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="size-4 text-brand-700" aria-hidden />
                  <h3 className="text-[15px] font-bold text-ink">User Plan &amp; Permission Mix</h3>
                </div>
                <button type="button" onClick={() => onTab('users')} className="cursor-pointer text-[12px] font-semibold text-brand-800 hover:underline">
                  Manage Users →
                </button>
              </div>

              <AdminDonutChart
                centerValue={usersTotal}
                centerLabel="Total users"
                onSelect={() => onTab('users')}
                segments={[
                  { key: 'healthy', label: 'Active (>7d)', value: usersHealthy, color: '#1E7F4F' },
                  { key: 'expiring', label: 'Expiring ≤7d', value: usersExpiring, color: '#D97706' },
                  { key: 'locked', label: 'Expired / Off', value: usersExpired + usersDisallowed + usersDisabled, color: '#C2362B' },
                  { key: 'none', label: 'No Plan Yet', value: usersNoPlan, color: '#66776D' },
                ]}
              />
            </div>

            {/* Security, Resets & Device Pulse */}
            <div className="border-t border-line-soft pt-4">
              <h3 className="mb-2.5 text-[14px] font-bold text-ink">Security &amp; Access Controls</h3>
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <button type="button" onClick={() => onTab('access')}
                  className="cursor-pointer rounded-xl border border-line-soft bg-soft/75 p-2.5 text-left transition-colors hover:bg-soft">
                  <div className="flex items-center gap-1 text-ink-3"><ShieldAlert className="size-3.5" aria-hidden /> Logins (14d)</div>
                  <div className="tnum mt-1 font-bold text-ink">{loginOk} ok</div>
                  <div className={cn('tnum text-[11px]', loginFail > 0 ? 'font-semibold text-danger' : 'text-ink-3')}>{loginFail} failed</div>
                </button>

                <button type="button" onClick={() => onTab('users')}
                  className="cursor-pointer rounded-xl border border-line-soft bg-soft/75 p-2.5 text-left transition-colors hover:bg-soft">
                  <div className="flex items-center gap-1 text-ink-3"><KeyRound className="size-3.5" aria-hidden /> Resets</div>
                  <div className={cn('tnum mt-1 font-bold', resets.pending > 0 ? 'text-warn' : 'text-ink')}>{resets.pending} pending</div>
                  <div className="tnum text-[11px] text-ink-3">{resets.resolved} resolved</div>
                </button>

                <button type="button" onClick={() => onTab('access')}
                  className="cursor-pointer rounded-xl border border-line-soft bg-soft/75 p-2.5 text-left transition-colors hover:bg-soft">
                  <div className="flex items-center gap-1 text-ink-3"><Laptop className="size-3.5" aria-hidden /> Devices</div>
                  <div className="tnum mt-1 font-bold text-ink">{shop.devices_active} active</div>
                  <div className="tnum text-[11px] text-ink-3">{shop.devices_revoked ?? 0} revoked</div>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Operations Row 2: Pending Verification Queue + Audit Timeline & Notifications */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* Left: Pending Verification Queue + Recent Audit Activity */}
        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
              <div>
                <h2 className="text-[16px] font-bold text-ink">Pending Payment Verifications</h2>
                <p className="text-[12px] text-ink-3">Approve to start package time immediately from verification.</p>
              </div>
              <button type="button" onClick={() => onTab('payments')}
                className="cursor-pointer rounded-full border border-brand-700/50 px-3 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">
                View all ({stats.pending_count})
              </button>
            </div>
            {!d.pending_payments.length ? (
              <Empty icon={<CheckCircle2 className="size-5 text-ok" />} title="No pending payments"
                children="New UPI payment notifications from the billboard user appear here automatically." />
            ) : (
              <div className="divide-y divide-line-soft">
                {d.pending_payments.map(p => (
                  <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-4 transition-colors hover:bg-soft/50">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11.5px] font-bold text-ink-3">#{p.id}</span>
                        <b className="text-[14.5px] text-ink">{p.plan_label}</b>
                        <b className="tnum text-[14.5px] text-brand-800">{rs(p.amount)}</b>
                        <Pill tone="warn">Pending</Pill>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
                        <span className="inline-flex items-center gap-1">
                          UTR: <b className="font-mono text-ink">{p.utr}</b>
                          {p.utr && (
                            <button type="button" onClick={() => copyUtr(p.id, p.utr)} aria-label="Copy UTR"
                              className="grid size-6 cursor-pointer place-items-center rounded-md text-ink-3 hover:bg-line-soft hover:text-ink">
                              {copiedId === p.id ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
                            </button>
                          )}
                        </span>
                        {p.payer_name && <span>· Sender: <b className="text-ink">{p.payer_name}</b></span>}
                      </div>
                      <div className="text-[11.5px] text-ink-3">Submitted {formatDateTime(p.created_at)}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="primary" size="sm" icon={<ShieldCheck className="size-3.5" />}
                        onClick={() => openApproveDialog(p, sub.active, sub.expires_at)}>
                        Verify &amp; Approve
                      </Button>
                      <Button variant="danger" size="sm" icon={<XCircle className="size-3.5" />}
                        onClick={() => openRejectDialog(p)}>
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Audit Activity */}
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line-soft px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Lock className="size-4 text-brand-700" aria-hidden />
                <h2 className="text-[15px] font-bold text-ink">Recent Security &amp; Audit Activity</h2>
              </div>
              <button type="button" onClick={() => onTab('access')}
                className="cursor-pointer text-[12px] font-semibold text-brand-800 hover:underline">
                Full audit log →
              </button>
            </div>
            {!d.recent_audit.length ? (
              <Empty title="No recent audit events" />
            ) : (
              <div className="divide-y divide-line-soft">
                {d.recent_audit.slice(0, 6).map(a => (
                  <div key={a.id} className="flex flex-wrap items-center gap-2.5 px-5 py-2.5 text-[12.5px]">
                    <Pill tone={a.action.includes('approve') || a.action.includes('grant') ? 'ok' : a.action.includes('reject') || a.action.includes('fail') || a.action.includes('revoke') || a.action.includes('cancel') ? 'danger' : 'brand'}>
                      {a.action}
                    </Pill>
                    <span className="min-w-0 flex-1 truncate text-ink">{a.detail || '—'}</span>
                    <span className="text-ink-3">{a.user_name}</span>
                    <span className="tnum text-[11.5px] text-ink-3">{formatDateTime(a.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Notifications + Shop & Admin Identity Snapshot */}
        <div className="space-y-5">
          {/* Notifications Feed */}
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-line-soft px-5 py-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-bold text-ink">Notifications</h2>
                {stats.unread_notifications > 0 && <Pill tone="warn">{stats.unread_notifications} unread</Pill>}
              </div>
              {stats.unread_notifications > 0 && (
                <button type="button" onClick={() => adminMarkNotifRead({ all: true })}
                  className="cursor-pointer text-[12px] font-semibold text-brand-800 hover:underline">
                  Mark all read
                </button>
              )}
            </div>
            {!d.recent_notifications.length ? (
              <Empty icon={<Bell className="size-5" />} title="No notifications yet" />
            ) : (
              <div className="max-h-[280px] divide-y divide-line-soft overflow-y-auto scroll-thin">
                {d.recent_notifications.map(n => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.is_read) adminMarkNotifRead({ id: n.id });
                      if (n.reset_id) onTab('users');
                      else if (n.payment_id) onTab('payments');
                    }}
                    className={cn('block w-full cursor-pointer px-5 py-3 text-left transition-colors hover:bg-soft', !n.is_read && 'bg-brand-50/50')}
                  >
                    <div className="flex items-center gap-2">
                      {!n.is_read && <span className="size-2 shrink-0 rounded-full bg-brand-700" aria-hidden />}
                      <b className="truncate text-[13px] text-ink">{n.title}</b>
                      <span className="ml-auto shrink-0 text-[11px] text-ink-3">{formatDateTime(n.created_at)}</span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-2">{n.message}</p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Shop & Package Snapshot */}
          <section className="card p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-full bg-brand-700/10 text-brand-700"><Store className="size-4" aria-hidden /></span>
              <div>
                <h2 className="text-[15px] font-bold text-ink">{shop.shop_name}</h2>
                <div className="text-[12px] text-ink-3">Account, UPI &amp; Package Details</div>
              </div>
            </div>
            <div className="divide-y divide-line-soft text-[12.5px]">
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Owner Email</span><b className="truncate text-ink">{shop.owner_email || '—'}</b></div>
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Owner Phone</span><b className="tnum text-ink">{shop.owner_phone || '—'}</b></div>
              <div className="flex items-center justify-between gap-2 py-2">
                <span className="text-ink-3">Active UPI ID</span>
                <span className="inline-flex items-center gap-1.5">
                  <b className="font-mono text-ink">{upi.upi_id || 'Not set'}</b>
                  {upi.upi_id && (
                    <button type="button" onClick={copyAdminUpi} aria-label="Copy UPI ID"
                      className="grid size-6 cursor-pointer place-items-center rounded-md text-ink-3 hover:bg-line-soft hover:text-ink">
                      {copiedUpi ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
                    </button>
                  )}
                </span>
              </div>
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Package Started</span><b className="tnum text-ink">{formatDateTime(sub.started_at)}</b></div>
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Package Expires</span><b className="tnum text-ink">{formatDateTime(sub.expires_at)}</b></div>
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Shop Footprints</span><b className="tnum text-ink">{shop.bills_total.toLocaleString('en-IN')} bills · {shop.products_active} products</b></div>
              <div className="flex justify-between gap-2 py-2"><span className="text-ink-3">Owner Last Login</span><b className="tnum text-ink">{formatDateTime(shop.owner_last_login)}</b></div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
