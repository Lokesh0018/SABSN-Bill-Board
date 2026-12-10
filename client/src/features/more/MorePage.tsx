import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { BarChart3, ChevronRight, Clock4, Download, FileText, LogOut, Package, ReceiptText, Settings, Smartphone } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { useBadges } from '@/app/useBadges';
import { Avatar, IconBadge, PageHeader, type KpiTone } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useIsOwner, useSession } from '@/stores/session';
import { download } from '@/api/client';
import { gstStateText } from '@/lib/gst';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { GstBillDialog } from '@/features/gst/components/GstBillDialog';
import { activeProducts, useProducts } from '@/features/products/queries';

function Row({ icon, tone = 'brand', label, hint, right, onClick, badge }: {
  icon: ReactNode; tone?: KpiTone; label: ReactNode; hint?: ReactNode; right?: ReactNode; onClick: () => void; badge?: number;
}) {
  return (
    <li>
      <button onClick={onClick}
        className="flex min-h-[60px] w-full cursor-pointer items-center gap-3.5 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-soft active:bg-soft focus-visible:bg-soft">
        <IconBadge icon={icon} tone={tone} className="size-10 rounded-xl [&>svg]:size-5" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[14px]">{label}</b>
          {hint && <span className="block truncate text-[12px] text-ink-3">{hint}</span>}
        </span>
        {!!badge && <b className="tnum grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-leaf-500 px-2 text-[11.5px] text-brand-900">{badge}</b>}
        {right != null && right !== '' && <span className="tnum max-w-[40%] shrink-0 truncate text-[12.5px] font-semibold text-ink-3">{right}</span>}
        <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
      </button>
    </li>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{title}</h2>
      <ul className="card divide-y divide-line-soft overflow-hidden">{children}</ul>
    </section>
  );
}

/** Phone menu for the sections that are not bottom tabs. */
export function MorePage() {
  const navigate = useNavigate();
  const owner = useIsOwner();
  const { user, settings, logout } = useSession();
  const badges = useBadges();
  const products = activeProducts(useProducts().data);
  // on a computer the sidebar has everything: no "More" page there
  useEffect(() => { if (matchMedia('(min-width: 768px)').matches) navigate('/', { replace: true }); }, [navigate]);
  if (!owner) return null;
  const gst = gstStateText(settings);

  return (
    <Page>
      <PageHeader title="More" />

      <div className="card flex items-center gap-3 px-4 py-3">
        <Avatar name={user?.name || ''} className="size-11 text-[14px]" />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[15px]">{user?.name}</b>
          <span className="block text-[12px] text-ink-3">Logged in · Owner</span>
        </span>
      </div>

      <Group title="Money">
        <Row icon={<BarChart3 />} label="Sales reports" hint="Day, month and product sales" onClick={() => navigate('/reports')} />
        <Row icon={<Clock4 />} tone="soil" label="Pay later (dues)" hint="Customers who still have to pay" badge={badges?.dues} onClick={() => navigate('/dues')} />
        <Row icon={<ReceiptText />} tone="info" label="Purchases" hint="Bills from your suppliers" onClick={() => navigate('/gst/purchases')} />
        <Row icon={<FileText />} tone={gst.on ? 'ok' : 'brand'} label="GST on bills" hint={gst.text} onClick={() => openDialog(<GstBillDialog />)} />
      </Group>

      <Group title="Shop">
        <Row icon={<Package />} label="Products" hint="Add, edit, photos, import" right={products.length || undefined} onClick={() => navigate('/products')} />
        <Row icon={<Settings />} label="Shop details, printers & login" onClick={() => navigate('/settings')} />
        <Row icon={<Smartphone />} label="Devices" hint="Phones and computers that can log in" right={badges?.phones || undefined} onClick={() => navigate('/settings')} />
        <Row icon={<Download />} label="Backup" hint="Download all your data" onClick={() => { download('backup'); toast('Backup downloading…'); }} />
      </Group>

      <button onClick={logout}
        className={cn('card flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 text-[14px] font-semibold text-danger',
          'transition-colors duration-150 hover:bg-danger-soft active:bg-danger-soft')}>
        <LogOut className="size-4.5" aria-hidden />Log out
      </button>
    </Page>
  );
}
