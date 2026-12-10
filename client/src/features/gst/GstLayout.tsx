import type { ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { CalendarClock, CalendarRange, FileText, FolderDown, LayoutDashboard, ReceiptText, Settings2 } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, ErrorState, KpiSkeleton, ListSkeleton, PageHeader } from '@/components/ui';
import { useSettings } from '@/stores/session';
import { gstScheme } from '@/lib/gst';
import { cn } from '@/lib/cn';
import { useGstOverview, type GstCtx } from './queries';

const tabCls = (isActive: boolean, sub?: boolean) => cn(
  'inline-flex h-11 shrink-0 items-center gap-2 rounded-lg px-3.5 text-[13px] font-semibold transition-colors md:h-9',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
  isActive
    ? sub ? 'bg-brand-700 text-white shadow-sm' : 'bg-surface text-ink shadow-sm ring-1 ring-line'
    : 'text-ink-2 hover:bg-surface/60 hover:text-ink',
);

function Tab({ to, end, active, icon, label, badge, sub }: { to: string; end?: boolean; active?: boolean; icon: ReactNode; label: ReactNode; badge?: number; sub?: boolean }) {
  return (
    <NavLink end={end} to={to} className={({ isActive }) => tabCls(active ?? isActive, sub)}>
      <span className="[&>svg]:size-4" aria-hidden>{icon}</span>
      <span>{label}</span>
      {!!badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1.5 text-[11px] font-bold text-white" aria-label={`${badge} due`}>{badge}</span>}
    </NavLink>
  );
}

export function GstLayout() {
  const settings = useSettings();
  const navigate = useNavigate();
  const scheme = gstScheme(settings);
  if (scheme === 'none') {
    return (
      <Page>
        <Card className="mx-auto flex w-full max-w-lg flex-col items-center gap-3 p-8 text-center">
          <span className="grid size-16 place-items-center rounded-2xl bg-brand-50 text-brand-700" aria-hidden><FileText className="size-8" /></span>
          <h1 className="text-[20px] font-extrabold">GST Returns</h1>
          <p className="text-[13.5px] text-ink-2">Your shop has no GSTIN yet, so bills say <b>BILL</b> and no GST returns are needed.</p>
          <p className="text-[13.5px] text-ink-2">Got a GSTIN? Add it in <b>Settings → Shop profile</b>. GST returns and the GST bill title start at once.</p>
          <Button variant="primary" size="lg" icon={<Settings2 className="size-4" />} onClick={() => navigate('/settings')}>Open Settings</Button>
        </Card>
      </Page>
    );
  }
  return <GstShell regular={scheme === 'regular'} />;
}

function GstShell({ regular }: { regular: boolean }) {
  const [sp, setSp] = useSearchParams();
  const { pathname } = useLocation();
  const fy = sp.get('fy') || '';
  const q = useGstOverview(fy);
  const ov = q.data;
  const keep = fy ? `?fy=${encodeURIComponent(fy)}` : '';
  const inCa = /\/gst\/(cmp08|gstr4|files)/.test(pathname);
  const pick = Number(sp.get('q')) || 0;
  const quarter = pick || (ov ? (ov.quarters.find(x => x.status === 'due' || x.status === 'overdue') || ov.quarters.find(x => x.status === 'open') || ov.quarters[0])?.q || 1 : 1);
  const setQuarter = (n: number) => { const next = new URLSearchParams(sp); next.set('q', String(n)); setSp(next, { replace: true }); };

  // returns waiting to be paid / filed (shown as small red counts on the tabs)
  const dueQ = ov && !regular ? ov.quarters.filter(x => x.status === 'due' || x.status === 'overdue').length : 0;
  const dueY = ov && !regular && (ov.annual.status === 'due' || ov.annual.status === 'overdue') ? 1 : 0;

  return (
    <Page wide>
      <PageHeader title="GST"
        subtitle={ov ? <>{ov.settings.gst_scheme === 'composition' ? 'Composition scheme' : 'Regular GST'} · GSTIN <b className="font-mono text-ink">{ov.settings.gstin || 'not set'}</b></> : ' '}
        actions={ov && (
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">
            <CalendarRange className="size-4 text-ink-3" aria-hidden />
            <span>Year</span>
            <select className="input h-11 w-auto pr-8 md:h-9" value={ov.fy} aria-label="Financial year"
              onChange={e => { const next = new URLSearchParams(sp); next.set('fy', e.target.value); next.delete('q'); setSp(next); }}>
              {ov.fys.map(f => <option key={f} value={f}>FY {f}</option>)}
            </select>
          </label>
        )} />

      <div className="flex flex-col gap-2">
        <nav aria-label="GST sections" className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl bg-line-soft p-1 sm:w-fit">
          <Tab end to={`/gst${keep}`} icon={<LayoutDashboard />} label="Home" badge={dueQ + dueY} />
          <Tab to={`/gst/purchases${keep}`} icon={<ReceiptText />} label="Purchases" />
          <Tab to={`/gst/${regular ? 'files' : 'cmp08'}${keep}`} active={inCa} icon={<FolderDown />} label="For CA" />
        </nav>
        {inCa && (
          <nav aria-label="Returns and files" className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1 sm:w-fit">
            {!regular && <Tab sub to={`/gst/cmp08${keep}`} icon={<CalendarClock />} label={<>Quarterly <span className="font-medium opacity-75">· CMP-08</span></>} badge={dueQ} />}
            {!regular && <Tab sub to={`/gst/gstr4${keep}`} icon={<CalendarRange />} label={<>Yearly <span className="font-medium opacity-75">· GSTR-4</span></>} badge={dueY} />}
            <Tab sub to={`/gst/files${keep}`} icon={<FolderDown />} label="Files for CA" />
          </nav>
        )}
      </div>

      {q.isPending ? <><KpiSkeleton /><ListSkeleton /></> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        : ov && <Outlet context={{ fy: ov.fy, ov, quarter, setQuarter } satisfies GstCtx} />}
    </Page>
  );
}
