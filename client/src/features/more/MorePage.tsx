import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { BarChart3, ChevronRight, Clock4, Crown, Download, LogOut, Package, ReceiptText, Settings, Smartphone, FileText } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { useBadges } from '@/app/useBadges';
import { PageHeader } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useFeature, useIsOwner, useSession } from '@/stores/session';
import { download } from '@/api/client';
import { gstStateText } from '@/lib/gst';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { useFeatureGate } from '@/features/plan/components/Locked';
import { GstBillDialog } from '@/features/gst/components/GstBillDialog';
import { activeProducts, useProducts } from '@/features/products/queries';
import { useEffect } from 'react';

function Row({ icon, label, right, onClick, danger, badge }: { icon: ReactNode; label: ReactNode; right?: ReactNode; onClick: () => void; danger?: boolean; badge?: number }) {
  return (
    <button onClick={onClick} className={cn('flex w-full items-center gap-3.5 px-4 py-3.5 text-left hover:bg-soft', danger && 'text-danger')}>
      <span className={cn('grid size-9 place-items-center rounded-xl', danger ? 'bg-danger-soft' : 'bg-brand-50 text-brand-700')}>{icon}</span>
      <span className="flex-1 text-[14px] font-semibold">{label}</span>
      {!!badge && <b className="grid h-5 min-w-5 place-items-center rounded-full bg-leaf-500 px-1.5 text-[10.5px] text-brand-900">{badge}</b>}
      {right && <span className="text-[12.5px] text-ink-3">{right}</span>}
      {!danger && <ChevronRight className="size-4 text-ink-3" />}
    </button>
  );
}

/** Phone menu for the sections that are not bottom tabs. */
export function MorePage() {
  const navigate = useNavigate();
  const owner = useIsOwner();
  const { user, license, settings, logout } = useSession();
  const badges = useBadges();
  const products = activeProducts(useProducts().data);
  const gstBills = useFeatureGate('gst_bills', 'GST on bills');
  const backup = useFeatureGate('backup', 'Full backup download');
  const purchases = useFeature('purchases');
  // on a computer the sidebar has everything: no "More" page there
  useEffect(() => { if (matchMedia('(min-width: 768px)').matches) navigate('/', { replace: true }); }, [navigate]);
  if (!owner) return null;

  const L = license;
  const planRight = L?.state === 'active' ? (L.days_left <= 5 ? <b className="text-warn">{L.days_left}d left</b> : <b className="text-ok">{L.plan_name}</b>) : <b className="text-danger">Pay now</b>;
  return (
    <Page>
      <PageHeader title="More" subtitle={`Logged in as ${user?.name}`} />
      <div className="card divide-y divide-line-soft overflow-hidden">
        <Row icon={<BarChart3 className="size-4.5" />} label="Sales reports" onClick={() => navigate('/reports')} />
        <Row icon={<Crown className="size-4.5" />} label="My Plan & payment" right={planRight} badge={badges?.plan} onClick={() => navigate('/plan')} />
        <Row icon={<Clock4 className="size-4.5" />} label="Pay later (dues)" badge={badges?.dues} onClick={() => navigate('/dues')} />
        <Row icon={<Package className="size-4.5" />} label="Products" right={products.length} onClick={() => navigate('/products')} />
        <Row icon={<ReceiptText className="size-4.5" />} label="Purchases" right={purchases ? undefined : '🔒'} onClick={() => navigate('/gst/purchases')} />
        <Row icon={<FileText className="size-4.5" />} label="GST on bills" right={gstBills.has ? gstStateText(settings).text : '🔒'} onClick={gstBills.guard(() => openDialog(<GstBillDialog />))} />
        <Row icon={<Settings className="size-4.5" />} label="Shop details, printers & login" onClick={() => navigate('/settings')} />
        <Row icon={<Smartphone className="size-4.5" />} label="Devices" right={badges?.phones} onClick={() => navigate('/settings')} />
        <Row icon={<Download className="size-4.5" />} label="Backup" right={backup.has ? undefined : '🔒'} onClick={backup.guard(() => { download('backup'); toast('Backup downloading…'); })} />
        <Row icon={<LogOut className="size-4.5" />} label="Log out" danger onClick={logout} />
      </div>
    </Page>
  );
}
