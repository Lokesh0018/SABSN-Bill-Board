import { useState, type FormEvent } from 'react';
import { Activity, CalendarPlus, KeyRound, Laptop, Lock, Mail, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { apiPost } from '@/api/client';
import { Button, Chips, Empty, Field, FormError, ListSkeleton, Modal, PageHeader, PasswordInput, Pill, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { errorText, toast } from '@/lib/notify';
import type { PlanId } from '@/features/subscription/queries';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import { useAdminSession } from './adminStore';
import {
  adminGrantAccess, adminRevokeAccess, adminRevokeDevice,
  useAdminAudit, useAdminDevices, type AdminOverview,
} from './queries';

function ChangeAdminPasswordModal() {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (f.next !== f.again) return setErr('New passwords do not match.');
    setBusy(true); setErr('');
    try {
      await apiPost('admin/password', { old: f.old, new: f.next });
      closeDialog();
      toast.success('Admin password changed');
    } catch (e2) { setErr(errorText(e2)); setBusy(false); }
  };

  return (
    <Modal title="Change Admin password" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Cancel</Button><Spacer /><Button variant="primary" loading={busy} onClick={() => save()}>Save</Button></>}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Current password"><PasswordInput data-autofocus value={f.old} onChange={e => setF(x => ({ ...x, old: e.target.value }))} /></Field>
        <Field label="New password (8+ chars, letters & numbers)"><PasswordInput value={f.next} onChange={e => setF(x => ({ ...x, next: e.target.value }))} /></Field>
        <Field label="Confirm new password"><PasswordInput value={f.again} onChange={e => setF(x => ({ ...x, again: e.target.value }))} /></Field>
        <FormError>{err}</FormError>
      </form>
    </Modal>
  );
}

function ChangeAdminEmailModal({ current }: { current: string }) {
  const [email, setEmail] = useState(current);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await apiPost<{ email: string }>('admin/email', { email: email.trim().toLowerCase(), password });
      const cur = useAdminSession.getState().admin;
      if (cur) useAdminSession.setState({ admin: { ...cur, email: r.email } });
      closeDialog();
      toast.success('Admin email updated');
    } catch (e2) { setErr(errorText(e2)); setBusy(false); }
  };

  return (
    <Modal title="Change Admin email" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Cancel</Button><Spacer /><Button variant="primary" loading={busy} onClick={() => save()}>Save</Button></>}>
      <form onSubmit={save} className="space-y-3">
        <Field label="New Admin email"><input data-autofocus className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Current password"><PasswordInput value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <FormError>{err}</FormError>
      </form>
    </Modal>
  );
}

export function AdminAccessTab({ overview }: { overview: AdminOverview }) {
  const admin = useAdminSession(s => s.admin);
  const devices = useAdminDevices();
  const audit = useAdminAudit();

  const [plan, setPlan] = useState<PlanId>('monthly');
  const [days, setDays] = useState('');
  const [extend, setExtend] = useState(true);
  const [grantNote, setGrantNote] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);

  const [revokeReason, setRevokeReason] = useState('');
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokingDev, setRevokingDev] = useState<number | null>(null);
  const [auditFilter, setAuditFilter] = useState<'all' | 'payments' | 'security'>('all');

  const grant = async (e: FormEvent) => {
    e.preventDefault();
    setGrantBusy(true);
    try {
      await adminGrantAccess({
        plan,
        days: days.trim() ? Number(days) : undefined,
        extend,
        note: grantNote.trim(),
      });
      setDays('');
      setGrantNote('');
      toast.success('Application access granted');
    } catch (e2) { toast.error(errorText(e2)); }
    setGrantBusy(false);
  };

  const revoke = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeReason.trim()) return toast.error('Enter a reason to lock access.');
    setRevokeBusy(true);
    try {
      await adminRevokeAccess(revokeReason.trim());
      setRevokeReason('');
      toast.success('Billing access locked immediately');
    } catch (e2) { toast.error(errorText(e2)); }
    setRevokeBusy(false);
  };

  const revokeDev = async (id: number) => {
    setRevokingDev(id);
    try {
      await adminRevokeDevice(id);
      toast.success('Device revoked');
    } catch (e2) { toast.error(errorText(e2)); }
    setRevokingDev(null);
  };

  const allLogs = audit.data?.logs || [];
  const filteredLogs = allLogs.filter(l => {
    if (auditFilter === 'payments') return /pay|approve|reject|plan|upi|grant|revoke|cancel|reverify/i.test(l.action);
    if (auditFilter === 'security') return /login|fail|password|email|device|reset|pin|admin/i.test(l.action);
    return true;
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Access Control, Devices & Logs"
        subtitle="Manage manual access overrides, connected shop devices, admin account, and audit history."
      />

      {/* Access & Security Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Shop Subscription Gate</span>
            <span className="grid size-7 place-items-center rounded-full bg-brand-700/10 text-brand-700"><ShieldCheck className="size-3.5" aria-hidden /></span>
          </div>
          <div className="mt-1.5 text-[20px] font-extrabold text-ink">
            {overview.subscription.active ? 'Unlocked (Active)' : 'Locked'}
          </div>
          <div className="tnum text-[11.5px] text-ink-3">
            {overview.subscription.active ? `Expires ${formatDateTime(overview.subscription.expires_at)}` : 'Requires payment verification or manual grant'}
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Trusted Devices</span>
            <span className="grid size-7 place-items-center rounded-full bg-info/10 text-info"><Laptop className="size-3.5" aria-hidden /></span>
          </div>
          <div className="tnum mt-1.5 text-[20px] font-extrabold text-ink">{overview.shop.devices_active} active</div>
          <div className="tnum text-[11.5px] text-ink-3">{overview.shop.devices_revoked ?? 0} revoked devices</div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Audit Trail Loaded</span>
            <span className="grid size-7 place-items-center rounded-full bg-ok/10 text-ok"><Activity className="size-3.5" aria-hidden /></span>
          </div>
          <div className="tnum mt-1.5 text-[20px] font-extrabold text-ink">{allLogs.length} events</div>
          <div className="text-[11.5px] text-ink-3">Authentication, billing &amp; device history</div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Manual Grant / Extend */}
        <form onSubmit={grant} className="card space-y-4 p-5 md:p-6">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ok/10 text-ok"><CalendarPlus className="size-5" aria-hidden /></span>
            <div>
              <h2 className="text-[16px] font-bold text-ink">Manual Grant / Extend Access</h2>
              <p className="text-[12.5px] text-ink-3">For free trials, offline payments, or manual extensions.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Package Tier">
              <select className="input" value={plan} onChange={e => setPlan(e.target.value as PlanId)}>
                {overview.plans.map(p => <option key={p.id} value={p.id}>{p.label} ({p.months}m)</option>)}
              </select>
            </Field>
            <Field label="Custom Days · optional" hint="Leave blank to use package months">
              <input className="input tnum" type="number" min={1} max={1095} placeholder="e.g. 7 for trial" value={days} onChange={e => setDays(e.target.value)} />
            </Field>
          </div>
          <Field label="Admin Note · optional">
            <input className="input" maxLength={255} placeholder="e.g. 7-day trial / offline cash received" value={grantNote} onChange={e => setGrantNote(e.target.value)} />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink-2">
            <input type="checkbox" className="size-4 accent-brand-700" checked={extend} onChange={e => setExtend(e.target.checked)} />
            Extend from current expiry if plan is still active
          </label>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={grantBusy} icon={<ShieldCheck className="size-4" />}>
              Grant Access Now
            </Button>
          </div>
        </form>

        {/* Lock Access + Admin Account */}
        <div className="space-y-5">
          <form onSubmit={revoke} className="card space-y-3.5 p-5 md:p-6">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-danger/10 text-danger"><ShieldAlert className="size-5" aria-hidden /></span>
              <div>
                <h2 className="text-[16px] font-bold text-ink">Lock Billing Access</h2>
                <p className="text-[12.5px] text-ink-3">Immediately expires the current plan so the shop sees the payment screen.</p>
              </div>
            </div>
            <Field label="Reason">
              <input className="input" maxLength={255} placeholder="e.g. Payment reversed / trial ended" value={revokeReason} onChange={e => setRevokeReason(e.target.value)} />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" variant="danger" loading={revokeBusy} disabled={!overview.subscription.active} icon={<Lock className="size-4" />}>
                {overview.subscription.active ? 'Lock Billing Immediately' : 'Billing Already Locked'}
              </Button>
            </div>
          </form>

          <div className="card space-y-3 p-5 md:p-6">
            <h2 className="text-[16px] font-bold text-ink">Admin Account</h2>
            <div className="divide-y divide-line-soft rounded-xl border border-line-soft">
              <div className="flex items-center gap-3 px-3.5 py-2.5">
                <Mail className="size-4 text-ink-3" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-ink-3">Email</div>
                  <div className="truncate text-[13.5px] font-bold text-ink">{admin?.email}</div>
                </div>
                <Button size="sm" onClick={() => openDialog(<ChangeAdminEmailModal current={admin?.email || ''} />)}>Change</Button>
              </div>
              <div className="flex items-center gap-3 px-3.5 py-2.5">
                <KeyRound className="size-4 text-ink-3" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-ink-3">Password</div>
                  <div className="text-[13.5px] font-bold text-ink">••••••••</div>
                </div>
                <Button size="sm" onClick={() => openDialog(<ChangeAdminPasswordModal />)}>Change</Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Shop Devices */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5">
          <Laptop className="size-4 text-brand-700" aria-hidden />
          <h2 className="text-[16px] font-bold text-ink">Shop Devices</h2>
        </div>
        {devices.isPending ? <ListSkeleton rows={3} /> : !devices.data?.devices.length ? (
          <Empty title="No devices yet" />
        ) : (
          <div className="divide-y divide-line-soft">
            {devices.data.devices.map(d => (
              <div key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <b className="text-ink">{d.name}</b>
                    <Pill tone={d.revoked ? 'danger' : 'ok'}>{d.revoked ? 'Revoked' : 'Active'}</Pill>
                  </div>
                  <div className="text-[12px] text-ink-3">
                    Last used: {formatDateTime(d.last_used)} · Added: {formatDateTime(d.created_at)}
                  </div>
                </div>
                {!d.revoked && (
                  <Button variant="danger" size="sm" loading={revokingDev === d.id} icon={<Trash2 className="size-3.5" />}
                    onClick={() => revokeDev(d.id)}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Audit Log */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-brand-700" aria-hidden />
            <h2 className="text-[16px] font-bold text-ink">Recent System &amp; Verification Audit Log</h2>
          </div>
          <Chips
            value={auditFilter}
            onChange={setAuditFilter}
            options={[
              { value: 'all', label: `All (${allLogs.length})` },
              { value: 'payments', label: 'Plans & Payments' },
              { value: 'security', label: 'Auth & Security' },
            ]}
          />
        </div>
        {audit.isPending ? <ListSkeleton rows={4} /> : !filteredLogs.length ? (
          <Empty title="No audit logs match this filter" />
        ) : (
          <div className="max-h-[380px] divide-y divide-line-soft overflow-y-auto scroll-thin">
            {filteredLogs.map(l => (
              <div key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[12.5px] transition-colors hover:bg-soft/60">
                <Pill tone={l.action.includes('approve') || l.action.includes('grant') ? 'ok' : l.action.includes('reject') || l.action.includes('fail') || l.action.includes('revoke') || l.action.includes('cancel') ? 'danger' : 'brand'}>
                  {l.action}
                </Pill>
                <span className="min-w-0 flex-1 truncate text-ink">{l.detail || '—'}</span>
                <span className="text-ink-3">{l.user_name}</span>
                <span className="tnum text-ink-3">{formatDateTime(l.at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
