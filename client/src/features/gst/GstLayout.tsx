import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { FileText } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { Button, ErrorState, PageHeader, PageLoader } from '@/components/ui';
import { useFeature, useSettings } from '@/stores/session';
import { gstScheme } from '@/lib/gst';
import { cn } from '@/lib/cn';
import { LockedPage } from '@/features/plan/components/Locked';
import { useGstOverview, type GstCtx } from './queries';

const tabCls = ({ isActive }: { isActive: boolean }) => cn('h-9 shrink-0 rounded-lg px-3.5 text-[13px] font-semibold leading-9 transition',
  isActive ? 'bg-surface text-ink shadow-sm ring-1 ring-line' : 'text-ink-2 hover:text-ink');

export function GstLayout() {
  const settings = useSettings();
  const hasGst = useFeature('gst');
  const navigate = useNavigate();
  const scheme = gstScheme(settings);
  if (!hasGst) return <LockedPage feature="gst" title="GST Returns" points={['CMP-08 every 3 months, worked out from your bills', 'GSTR-4 yearly return + Sales by HSN', 'Due-date reminders', 'Mark as filed with the ARN']} />;
  if (scheme === 'none') {
    return (
      <div className="mx-auto max-w-lg px-4 py-10">
        <div className="card flex flex-col items-center gap-3 p-8 text-center">
          <div className="grid size-16 place-items-center rounded-2xl bg-saffron-100 text-saffron-700"><FileText className="size-8" /></div>
          <h2 className="text-[20px] font-extrabold">GST Returns</h2>
          <p className="text-[13.5px] text-ink-2">Your shop has no GSTIN yet, so bills say <b>BILL</b> and no GST returns are needed.</p>
          <p className="text-[13.5px] text-ink-2">Got a GSTIN? Add it in <b>Settings → Shop profile</b>. GST returns and the GST bill title start at once.</p>
          <Button variant="primary" onClick={() => navigate('/settings')}>Open Settings</Button>
        </div>
      </div>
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

  return (
    <Page wide>
      <PageHeader title="GST"
        subtitle={ov ? <>{ov.settings.gst_scheme === 'composition' ? 'Composition scheme' : 'Regular GST'} · GSTIN <b className="text-ink">{ov.settings.gstin || 'not set'}</b></> : ' '}
        actions={ov && (
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ink-2">Year
            <select className="input h-9 w-auto pr-8" value={ov.fy} onChange={e => { const next = new URLSearchParams(sp); next.set('fy', e.target.value); next.delete('q'); setSp(next); }}>
              {ov.fys.map(f => <option key={f} value={f}>FY {f}</option>)}
            </select>
          </label>
        )} />
      <div className="flex flex-col gap-2">
        <nav className="no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-line-soft p-1">
          <NavLink end to={`/gst${keep}`} className={tabCls}>Home</NavLink>
          <NavLink to={`/gst/purchases${keep}`} className={tabCls}>Purchases</NavLink>
          <NavLink to={`/gst/${regular ? 'files' : 'cmp08'}${keep}`} className={() => tabCls({ isActive: inCa })}>For CA</NavLink>
        </nav>
        {inCa && (
          <nav className="no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-line p-1">
            {!regular && <NavLink to={`/gst/cmp08${keep}`} className={tabCls}>Quarterly payment · CMP-08</NavLink>}
            {!regular && <NavLink to={`/gst/gstr4${keep}`} className={tabCls}>Yearly return · GSTR-4</NavLink>}
            <NavLink to={`/gst/files${keep}`} className={tabCls}>Files for CA</NavLink>
          </nav>
        )}
      </div>
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
        : ov && <Outlet context={{ fy: ov.fy, ov, quarter, setQuarter } satisfies GstCtx} />}
    </Page>
  );
}
