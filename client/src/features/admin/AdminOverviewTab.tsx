import {
  AlertTriangle, Bell, CheckCircle2, Clock4, IndianRupee, KeyRound, QrCode, Receipt, ShieldCheck, Store, XCircle,
} from 'lucide-react';
import { Button, Empty, Kpi, PageHeader, Pill } from '@/components/ui';
import { rs } from '@/lib/format';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import { openApproveDialog, openRejectDialog } from './AdminPaymentsTab';
import { adminMarkNotifRead, type AdminOverview } from './queries';

export type AdminTab = 'overview' | 'payments' | 'users' | 'upi' | 'access';

export function AdminOverviewTab({ overview: d, onTab }: { overview: AdminOverview; onTab: (t: AdminTab) => void }) {
  const { subscription: sub, stats, shop, upi } = d;
  const statusLabel = sub.state === 'active' ? 'Active' : sub.state === 'ending' ? 'Ending Soon' : sub.state === 'ended' ? 'Expired (Locked)' : 'Not Activated';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin Dashboard"
        subtitle={`Managing ${shop.shop_name} · UPI verification, package timers, and application access.`}
        actions={
          <Button variant="primary" icon={<QrCode className="size-4" />} onClick={() => onTab('upi')}>
            {upi.configured ? 'UPI Settings' : 'Configure UPI ID'}
          </Button>
        }
      />

      {/* Action banners */}
      {!upi.configured && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3.5 text-[13px] text-warn">
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <b className="block text-ink">UPI ID is not configured yet</b>
            <span>Set your Admin UPI ID so the billboard user can pay and submit verification requests.</span>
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
            <span className="text-ink-2">Verify the UTR in your UPI app and approve to start the user’s package timer.</span>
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
            <span className="text-ink-2">Open Users to review their message and set a new password.</span>
          </div>
          <Button variant="primary" size="sm" onClick={() => onTab('users')}>Open Users</Button>
        </div>
      )}

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          strong
          icon={<ShieldCheck />}
          label="Application Access"
          value={statusLabel}
          sub={
            sub.active
              ? `${sub.days_left} ${sub.days_left === 1 ? 'day' : 'days'} left · expires ${formatDateTime(sub.expires_at)}`
              : sub.state === 'ended'
                ? `Expired ${formatDateTime(sub.expires_at)} · billing locked`
                : 'Billing locked until first payment approved'
          }
        />
        <Kpi
          icon={<Clock4 />}
          tone={stats.pending_count > 0 ? 'warn' : 'ok'}
          label="Pending Verifications"
          value={String(stats.pending_count)}
          sub={stats.pending_count > 0 ? `${rs(stats.pending_amount)} awaiting approval` : 'All caught up'}
        />
        <Kpi
          icon={<IndianRupee />}
          tone="ok"
          label="Verified Revenue"
          value={rs(stats.approved_amount)}
          sub={`${stats.approved_count} approved · ${stats.rejected_count} rejected`}
        />
        <Kpi
          icon={<Receipt />}
          tone="info"
          label="Shop Usage"
          value={`${shop.bills_total.toLocaleString('en-IN')} bills`}
          sub={`${shop.bills_today} today · ${shop.products_active} products · ${shop.devices_active} devices`}
        />
      </div>

      {/* Main split: Pending Queue + Notifications & Shop Snapshot */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Pending Verification Queue */}
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
            <div>
              <h2 className="text-[16px] font-bold text-ink">Pending Payment Verifications</h2>
              <p className="text-[12px] text-ink-3">Approve to start package time from approval moment.</p>
            </div>
            <button type="button" onClick={() => onTab('payments')}
              className="cursor-pointer rounded-full border border-brand-700/50 px-3 py-1 text-[12px] font-semibold text-brand-800 hover:bg-brand-50">
              View all
            </button>
          </div>
          {!d.pending_payments.length ? (
            <Empty icon={<CheckCircle2 className="size-5 text-ok" />} title="No pending payments"
              children="New UPI payment notifications from the billboard user will appear here automatically." />
          ) : (
            <div className="divide-y divide-line-soft">
              {d.pending_payments.map(p => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[14.5px] text-ink">{p.plan_label}</b>
                      <b className="tnum text-[14.5px] text-brand-800">{rs(p.amount)}</b>
                      <Pill tone="warn">Pending</Pill>
                    </div>
                    <div className="text-[12.5px] text-ink-2">
                      UTR: <b className="font-mono text-ink">{p.utr}</b>
                      {p.payer_name ? ` · ${p.payer_name}` : ''}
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

        {/* Right column: Notifications + Shop Details */}
        <div className="space-y-5">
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
              <div className="max-h-[300px] divide-y divide-line-soft overflow-y-auto scroll-thin">
                {d.recent_notifications.map(n => (
                  <div key={n.id}
                    onClick={() => {
                      if (!n.is_read) adminMarkNotifRead({ id: n.id });
                      if (n.reset_id) onTab('users');
                      else if (n.payment_id) onTab('payments');
                    }}
                    className={`cursor-pointer px-5 py-3 transition-colors hover:bg-soft ${!n.is_read ? 'bg-brand-50/50' : ''}`}>
                    <div className="flex items-center gap-2">
                      {!n.is_read && <span className="size-2 shrink-0 rounded-full bg-brand-700" aria-hidden />}
                      <b className="truncate text-[13px] text-ink">{n.title}</b>
                      <span className="ml-auto shrink-0 text-[11px] text-ink-3">{formatDateTime(n.created_at)}</span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-2">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-full bg-brand-700/10 text-brand-700"><Store className="size-4" aria-hidden /></span>
              <div>
                <h2 className="text-[15px] font-bold text-ink">{shop.shop_name}</h2>
                <div className="text-[12px] text-ink-3">Owner &amp; Package Details</div>
              </div>
            </div>
            <div className="divide-y divide-line-soft text-[12.5px]">
              <div className="flex justify-between py-2"><span className="text-ink-3">Owner Email</span><b className="text-ink">{shop.owner_email || '—'}</b></div>
              <div className="flex justify-between py-2"><span className="text-ink-3">Owner Phone</span><b className="tnum text-ink">{shop.owner_phone || '—'}</b></div>
              <div className="flex justify-between py-2"><span className="text-ink-3">Active UPI ID</span><b className="font-mono text-ink">{upi.upi_id || 'Not set'}</b></div>
              <div className="flex justify-between py-2"><span className="text-ink-3">Package Started</span><b className="tnum text-ink">{formatDateTime(sub.started_at)}</b></div>
              <div className="flex justify-between py-2"><span className="text-ink-3">Package Expires</span><b className="tnum text-ink">{formatDateTime(sub.expires_at)}</b></div>
              <div className="flex justify-between py-2"><span className="text-ink-3">Total Shop Sales</span><b className="tnum text-ink">{rs(shop.sales_total)}</b></div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
