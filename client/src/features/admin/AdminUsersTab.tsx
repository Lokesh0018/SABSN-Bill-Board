import { useState, type FormEvent } from 'react';
import { Ban, CalendarDays, Check, CheckCircle2, Copy, Crown, KeyRound, MessageSquare, Pencil, RefreshCw, ShieldCheck, Trash2, UserPlus, Users, XCircle } from 'lucide-react';
import {
  Avatar, Button, Chips, Empty, ErrorState, Field, FormError, ListSkeleton, Modal, PageHeader, PasswordInput, Pill, SearchInput, Spacer,
} from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { cleanPhone, dmy, prettyPhone, rs, today } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { PlanId } from '@/features/subscription/queries';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import {
  adminCreateUser, adminDeleteUser, adminResolveResetRequest, adminToggleUserBilling, adminUpdateUser,
  useAdminResetRequests, useAdminUsers,
  type AdminPlan, type PasswordResetRequest, type ShopUser,
} from './queries';

function addMonthsYmd(ymd: string, months: number): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '—';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1 + months, Number(m[3]));
  const y = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return dmy(`${y}-${mo}-${d}`);
}

/** Shown when Admin clicks "Allow Billing" on a user: selects which plan & start date before enabling access. */
function AllowBillingModal({ user, plans }: { user: ShopUser; plans: AdminPlan[] }) {
  const activePlans = plans.filter(p => p.active);
  const options = activePlans.length ? activePlans : plans;
  const [plan, setPlan] = useState<PlanId>((user.plan && options.some(p => p.id === user.plan) ? user.plan : options[0]?.id) || 'monthly');
  const [startDate, setStartDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const selectedPlan = options.find(p => p.id === plan) || options[0];

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!startDate) return setErr('Please pick a plan start date.');
    setBusy(true); setErr('');
    try {
      await adminToggleUserBilling(user.id, true, { plan, start_date: startDate });
      closeDialog();
      toast.success(`Billing allowed for ${user.name} (${selectedPlan?.label || plan} from ${dmy(startDate)})`);
    } catch (e2) {
      setErr(errorText(e2));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Allow billing · ${user.name}`}
      subtitle="Select the package plan and start date for this user account."
      size="md"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" loading={busy} icon={<CheckCircle2 className="size-4" />} onClick={() => submit()}>
            Allow Billing &amp; Start Plan
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border border-line-soft bg-panel px-4 py-3">
          <Avatar name={user.name} className="size-10" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <b className="truncate text-[14.5px] text-ink">{user.name}</b>
              <Pill tone={user.role === 'owner' ? 'brand' : 'info'}>{user.role === 'owner' ? 'Owner' : 'Staff'}</Pill>
            </div>
            <div className="truncate text-[12px] text-ink-3">{user.email}</div>
          </div>
        </div>

        <Field label="Select Plan *">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {options.map(p => {
              const on = plan === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlan(p.id)}
                  className={cn(
                    'flex cursor-pointer flex-col rounded-2xl border-2 p-3 text-left transition-all',
                    on ? 'border-brand-700 bg-brand-50/70 shadow-sm' : 'border-line-soft bg-white hover:border-line',
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <b className="text-[13.5px] text-ink">{p.label}</b>
                    {on && <CheckCircle2 className="size-4 text-brand-700" aria-hidden />}
                  </div>
                  <div className="tnum mt-1 text-[18px] font-bold text-brand-800">{rs(p.price)}</div>
                  <div className="text-[11.5px] text-ink-3">{p.months} {p.months === 1 ? 'month' : 'months'}</div>
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Plan Start Date *" hint={startDate === today() ? 'Starts immediately today upon saving' : `Starts on ${dmy(startDate)}`}>
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              type="date"
              className="input h-11 pl-10 tnum"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
            />
          </div>
        </Field>

        {selectedPlan && startDate && (
          <div className="rounded-2xl bg-ok-soft px-4 py-3 text-[12.5px] leading-relaxed text-[#17643f]">
            <b className="block">Access summary:</b>
            <span>
              <b>{user.name}</b> will be allowed to use billing on the <b>{selectedPlan.label}</b> plan from{' '}
              <b className="tnum">{dmy(startDate)}</b> until <b className="tnum">{addMonthsYmd(startDate, selectedPlan.months)}</b>.
              After expiry, billing locks automatically.
            </span>
          </div>
        )}

        <FormError>{err}</FormError>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function UserFormModal({ user, plans }: { user?: ShopUser; plans: AdminPlan[] }) {
  const edit = !!user;
  const activePlans = plans.filter(p => p.active);
  const options = activePlans.length ? activePlans : plans;
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState((user?.phone || '').replace(/\D/g, ''));
  const [role, setRole] = useState<'owner' | 'staff'>(user?.role || 'staff');
  const [password, setPassword] = useState('');
  const [billingAllowed, setBillingAllowed] = useState(user ? user.billing_allowed : true);
  const [plan, setPlan] = useState<PlanId>((user?.plan && options.some(p => p.id === user.plan) ? user.plan : options[0]?.id) || 'monthly');
  const [startDate, setStartDate] = useState(user?.plan_started_at ? user.plan_started_at.slice(0, 10) : today());
  const [assignPlan, setAssignPlan] = useState(!edit || !user?.plan_expires_at);
  const [active, setActive] = useState(user ? user.active : true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!name.trim()) return setErr('Name is required.');
    if (!email.trim()) return setErr('Email is required.');
    if (!edit && !password) return setErr('Password is required for a new user.');
    setBusy(true); setErr('');
    try {
      if (edit && user) {
        await adminUpdateUser({
          id: user.id,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          password: password || undefined,
          role,
          active,
          billing_allowed: billingAllowed,
          ...(billingAllowed && assignPlan ? { plan, start_date: startDate } : {}),
        });
        toast.success(`Updated ${name.trim()}`);
      } else {
        await adminCreateUser({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          password,
          role,
          billing_allowed: billingAllowed,
          ...(billingAllowed ? { plan, start_date: startDate } : {}),
        });
        toast.success(`Created user ${name.trim()}`);
      }
      closeDialog();
    } catch (e2) {
      setErr(errorText(e2));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={edit ? `Edit user · ${user?.name}` : 'Create new user'}
      subtitle={edit ? 'Update user details, password, and billing permissions.' : 'Create a user login, pick their plan, and set start date.'}
      size="md"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" loading={busy} onClick={() => save()}>
            {edit ? 'Save Changes' : 'Create User'}
          </Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-3.5">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Full Name *">
            <input data-autofocus className="input" maxLength={60} placeholder="e.g. Counter Staff 1" value={name} onChange={e => setName(e.target.value)} />
          </Field>
          <Field label="Role *">
            <select className="input" value={role} onChange={e => setRole(e.target.value as 'owner' | 'staff')}>
              <option value="staff">Staff (New Bill &amp; Bills)</option>
              <option value="owner">Owner (Full Shop + Subscription)</option>
            </select>
          </Field>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Login Email *">
            <input className="input" type="email" maxLength={120} placeholder="staff@example.com" value={email} onChange={e => setEmail(e.target.value)} spellCheck={false} autoCapitalize="none" />
          </Field>
          <Field label="Mobile · optional">
            <input className="input tnum" type="tel" maxLength={10} placeholder="10-digit mobile" value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} />
          </Field>
        </div>

        <Field label={edit ? 'New Password · optional' : 'Password *'} hint="8+ characters with letters and numbers">
          <PasswordInput maxLength={64} placeholder={edit ? 'Leave blank to keep existing password' : 'Minimum 8 characters'} value={password} onChange={e => setPassword(e.target.value)} />
        </Field>

        <div className="space-y-3 rounded-2xl border border-line-soft bg-panel p-3.5">
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] font-medium text-ink">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={billingAllowed} onChange={e => setBillingAllowed(e.target.checked)} />
            <span>
              <b className="block">Allow billing access</b>
              <span className="text-[12px] text-ink-3">When unchecked, this user cannot use billing even while a plan is active.</span>
            </span>
          </label>

          {billingAllowed && (
            <div className="space-y-2.5 border-t border-line-soft pt-2.5">
              {edit && (
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-ink">
                  <input type="checkbox" className="size-4 accent-brand-700" checked={assignPlan} onChange={e => setAssignPlan(e.target.checked)} />
                  Update plan &amp; start date
                </label>
              )}
              {(!edit || assignPlan) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Plan *">
                    <select className="input" value={plan} onChange={e => setPlan(e.target.value as PlanId)}>
                      {options.map(p => <option key={p.id} value={p.id}>{p.label} ({rs(p.price)} / {p.months}m)</option>)}
                    </select>
                  </Field>
                  <Field label="Start Date *">
                    <input type="date" className="input tnum" value={startDate} onChange={e => setStartDate(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
          )}

          {edit && (
            <label className="flex cursor-pointer items-start gap-2.5 border-t border-line-soft pt-2.5 text-[13px] font-medium text-ink">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={active} onChange={e => setActive(e.target.checked)} />
              <span>
                <b className="block">Account active</b>
                <span className="text-[12px] text-ink-3">Uncheck to disable login completely for this user.</span>
              </span>
            </label>
          )}
        </div>

        <FormError>{err}</FormError>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function generateTempPassword() {
  const digits = String(Math.floor(1000 + Math.random() * 9000));
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const a = letters[Math.floor(Math.random() * letters.length)];
  const b = letters[Math.floor(Math.random() * letters.length)];
  return `Sabsn@${a}${b}${digits}`;
}

function ResolveResetModal({ req }: { req: PasswordResetRequest }) {
  const [newPassword, setNewPassword] = useState(() => generateTempPassword());
  const [note, setNote] = useState('Password reset by admin');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const copyPw = async () => {
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopied(true);
      toast.success('New password copied');
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };

  const reset = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (newPassword.length < 8 || !/\p{L}/u.test(newPassword) || !/\d/.test(newPassword)) {
      return setErr('Password needs at least 8 characters with letters and numbers.');
    }
    setBusy(true); setErr('');
    try {
      await adminResolveResetRequest({ id: req.id, action: 'reset', new_password: newPassword, admin_note: note.trim() });
      closeDialog();
      toast.success(`Password reset for ${req.email}. Share the new password with the user.`);
    } catch (e2) {
      setErr(errorText(e2));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Reset password · ${req.matched_name || req.email}`}
      subtitle={`Request #${req.id} · ${req.email}`}
      size="md"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" loading={busy} icon={<KeyRound className="size-4" />} onClick={() => reset()}>
            Reset Password &amp; Resolve
          </Button>
        </>
      }
    >
      <form onSubmit={reset} className="space-y-3.5">
        <div className="rounded-2xl border border-line-soft bg-panel p-3.5 text-[13px] space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-ink">{req.email}</b>
            {req.matched_role ? (
              <Pill tone={req.matched_role === 'owner' ? 'brand' : 'info'}>Matched: {req.matched_role}</Pill>
            ) : (
              <Pill tone="danger">No matching account</Pill>
            )}
          </div>
          {req.user_name && <div className="text-[12px] text-ink-3">Sender: <b className="text-ink-2">{req.user_name}</b></div>}
          <div className="rounded-xl bg-white px-3 py-2 text-[12.5px] text-ink-2">
            “{req.message}”
          </div>
        </div>

        <Field label="New Password *" hint="Copy this password before saving so you can share it with the user">
          <div className="flex gap-2">
            <input
              data-autofocus
              className="input flex-1 font-mono"
              maxLength={64}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
            />
            <Button type="button" variant="secondary" size="md" icon={<RefreshCw className="size-3.5" />}
              onClick={() => setNewPassword(generateTempPassword())}>
              New
            </Button>
            <Button type="button" variant="secondary" size="md" icon={copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
              onClick={copyPw}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Field>

        <Field label="Admin Note · optional">
          <input className="input" maxLength={255} value={note} onChange={e => setNote(e.target.value)} />
        </Field>

        <FormError>{err}</FormError>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function userPlanWindowStatus(expiresAt: string | null): { label: string; tone: 'ok' | 'warn' | 'danger' | 'off' } | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt.replace(' ', 'T')).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  const days = Math.ceil(ms / 86_400_000);
  if (ms <= 0) return { label: 'Plan Expired', tone: 'danger' };
  if (days <= 7) return { label: `${days}d left`, tone: 'warn' };
  return { label: `${days}d active`, tone: 'ok' };
}

function DeleteUserModal({ user, isOnlyOwner }: { user: ShopUser; isOnlyOwner: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await adminDeleteUser(user.id);
      closeDialog();
      toast.success(`Deleted user ${user.name}`);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Delete user · ${user.name}`}
      subtitle="Permanently remove this shop login from the system."
      size="sm"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="danger" loading={busy} icon={<Trash2 className="size-4" />} onClick={confirmDelete}>
            Delete User
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-3 rounded-2xl border border-line-soft bg-panel px-4 py-3">
        <Avatar name={user.name} className="size-10" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <b className="truncate text-[14.5px] text-ink">{user.name}</b>
            <Pill tone={user.role === 'owner' ? 'brand' : 'info'}>{user.role === 'owner' ? 'Owner' : 'Staff'}</Pill>
          </div>
          <div className="truncate text-[12px] text-ink-3">{user.email}</div>
        </div>
      </div>

      <div className="rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3 text-[12.5px] leading-relaxed text-danger">
        This user login and all remembered sessions will be permanently removed. Any existing bills created by this user will remain safely preserved in shop records.
      </div>

      {isOnlyOwner && (
        <div className="rounded-2xl border border-warn/25 bg-warn-soft px-4 py-3 text-[12.5px] leading-relaxed text-warn">
          <b className="block text-ink">Last Owner Account</b>
          <span>Deleting this account leaves no active Owner login until you create a new Owner account here.</span>
        </div>
      )}

      <FormError>{err}</FormError>
    </Modal>
  );
}

export function AdminUsersTab({ planActive, plans }: { planActive: boolean; plans: AdminPlan[] }) {
  const q = useAdminUsers();
  const resetQ = useAdminResetRequests();
  const [filter, setFilter] = useState<'all' | 'allowed' | 'disallowed' | 'disabled'>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [dismissingId, setDismissingId] = useState<number | null>(null);

  const users = q.data?.users || [];
  const activeOwners = users.filter(u => u.role === 'owner' && u.active).length;
  const filtered = users.filter(u => {
    if (filter === 'allowed' && (!u.active || !u.billing_allowed)) return false;
    if (filter === 'disallowed' && u.billing_allowed) return false;
    if (filter === 'disabled' && u.active) return false;
    const s = search.trim().toLowerCase();
    if (s && !`${u.name} ${u.email} ${u.phone} ${u.role}`.toLowerCase().includes(s)) return false;
    return true;
  });

  const handleAllowOrDisallow = async (u: ShopUser) => {
    if (!u.billing_allowed) {
      // Clicking "Allow Billing" opens the Plan + Start Date selection modal!
      openDialog(<AllowBillingModal user={u} plans={plans} />);
      return;
    }
    setBusyId(u.id);
    try {
      await adminToggleUserBilling(u.id, false);
      toast.success(`Billing disallowed for ${u.name}`);
    } catch (e) { toast.error(errorText(e)); }
    setBusyId(null);
  };

  const remove = (u: ShopUser) => {
    openDialog(<DeleteUserModal user={u} isOnlyOwner={u.role === 'owner' && activeOwners <= 1} />);
  };

  const dismissReset = async (r: PasswordResetRequest) => {
    setDismissingId(r.id);
    try {
      await adminResolveResetRequest({ id: r.id, action: 'dismiss', admin_note: 'Dismissed by admin' });
      toast('Reset request dismissed');
    } catch (e) { toast.error(errorText(e)); }
    setDismissingId(null);
  };

  const resetRequests = resetQ.data?.requests || [];
  const pendingResets = resetRequests.filter(r => r.status === 'pending');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & Billing Permissions"
        subtitle="Create billboard users, handle password reset messages, and control who can use billing."
        actions={
          <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => openDialog(<UserFormModal plans={plans} />)}>
            Create User
          </Button>
        }
      />

      {/* User Access Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button type="button" onClick={() => setFilter('all')}
          className={cn('card cursor-pointer p-4 text-left transition-all', filter === 'all' && 'ring-2 ring-brand-700/40')}>
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Total Accounts</span>
            <span className="grid size-7 place-items-center rounded-full bg-brand-700/10 text-brand-700"><Users className="size-3.5" aria-hidden /></span>
          </div>
          <div className="tnum mt-1.5 text-[22px] font-extrabold text-ink">{users.length}</div>
          <div className="text-[11.5px] text-ink-3">{users.filter(u => u.role === 'owner').length} owner · {users.filter(u => u.role === 'staff').length} staff</div>
        </button>

        <button type="button" onClick={() => setFilter('allowed')}
          className={cn('card cursor-pointer p-4 text-left transition-all', filter === 'allowed' && 'ring-2 ring-ok/50')}>
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Billing Allowed</span>
            <span className="grid size-7 place-items-center rounded-full bg-ok-soft text-ok"><CheckCircle2 className="size-3.5" aria-hidden /></span>
          </div>
          <div className="tnum mt-1.5 text-[22px] font-extrabold text-ink">{users.filter(u => u.active && u.billing_allowed).length}</div>
          <div className="text-[11.5px] font-medium text-ok">Active access enabled</div>
        </button>

        <button type="button" onClick={() => setFilter('disallowed')}
          className={cn('card cursor-pointer p-4 text-left transition-all', filter === 'disallowed' && 'ring-2 ring-warn/50')}>
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Disallowed / Disabled</span>
            <span className="grid size-7 place-items-center rounded-full bg-warn-soft text-warn"><Ban className="size-3.5" aria-hidden /></span>
          </div>
          <div className="tnum mt-1.5 text-[22px] font-extrabold text-ink">{users.filter(u => !u.billing_allowed || !u.active).length}</div>
          <div className="text-[11.5px] text-ink-3">{users.filter(u => !u.active).length} account disabled</div>
        </button>

        <div className="card p-4 text-left">
          <div className="flex items-center justify-between text-[12px] font-semibold text-ink-3">
            <span>Password Resets</span>
            <span className={cn('grid size-7 place-items-center rounded-full', pendingResets.length ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok')}>
              <KeyRound className="size-3.5" aria-hidden />
            </span>
          </div>
          <div className="tnum mt-1.5 text-[22px] font-extrabold text-ink">{pendingResets.length}</div>
          <div className="text-[11.5px] text-ink-3">
            {pendingResets.length > 0
              ? 'Awaiting admin reset'
              : resetRequests.length > 0
                ? `${resetRequests.filter(r => r.status === 'resolved').length} resolved · All caught up`
                : 'No reset requests'}
          </div>
        </div>
      </div>

      {pendingResets.length > 0 && (
        <section className="card overflow-hidden border border-warn/25">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-[#FFF8EB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-full bg-warn-soft text-warn"><KeyRound className="size-4" aria-hidden /></span>
              <div>
                <h2 className="text-[15px] font-bold text-ink">Password Reset Requests</h2>
                <p className="text-[12px] text-ink-3">Messages sent by users from the login screen.</p>
              </div>
            </div>
            <Pill tone="warn">{pendingResets.length} pending</Pill>
          </div>
          <div className="divide-y divide-line-soft">
            {pendingResets.map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-3.5 px-5 py-3.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-[14px] text-ink">{r.email}</b>
                    {r.matched_role ? (
                      <Pill tone={r.matched_role === 'owner' ? 'brand' : 'info'}>{r.matched_name} · {r.matched_role}</Pill>
                    ) : (
                      <Pill tone="danger">No matching account</Pill>
                    )}
                    <Pill tone="warn">Pending</Pill>
                  </div>
                  <div className="flex items-start gap-1.5 text-[12.5px] text-ink-2">
                    <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
                    <span>“{r.message}”</span>
                  </div>
                  <div className="text-[11.5px] text-ink-3">
                    {r.user_name ? `From: ${r.user_name} · ` : ''}Requested {formatDateTime(r.created_at)}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {r.matched_role && (
                    <Button variant="primary" size="sm" icon={<KeyRound className="size-3.5" />}
                      onClick={() => openDialog(<ResolveResetModal req={r} />)}>
                      Reset Password
                    </Button>
                  )}
                  <Button variant="danger" size="sm" loading={dismissingId === r.id} icon={<XCircle className="size-3.5" />}
                    onClick={() => dismissReset(r)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!planActive && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          <Ban className="size-4.5 shrink-0" aria-hidden />
          <span><b>Shop subscription is inactive/expired:</b> Users without an active assigned plan window cannot use billing right now.</span>
        </div>
      )}

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${users.length})` },
            { value: 'allowed', label: `Billing Allowed (${users.filter(u => u.active && u.billing_allowed).length})` },
            { value: 'disallowed', label: `Disallowed (${users.filter(u => !u.billing_allowed).length})` },
            { value: 'disabled', label: `Disabled (${users.filter(u => !u.active).length})` },
          ]}
        />
        <div className="min-w-[220px] flex-1 sm:max-w-xs sm:ml-auto">
          <SearchInput value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, phone…" />
        </div>
      </div>

      {q.isPending ? <ListSkeleton rows={4} /> : q.isError ? <ErrorState message={errorText(q.error)} onRetry={() => q.refetch()} /> : filtered.length === 0 ? (
        <div className="card">
          <Empty icon={<Users className="size-5" />} title="No users found"
            children={users.length === 0 ? 'Click Create User to add a staff or owner account.' : 'Try changing the filter or search query.'} />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="divide-y divide-line-soft">
            {filtered.map(u => {
              const win = userPlanWindowStatus(u.plan_expires_at);
              return (
              <div key={u.id} className="flex flex-wrap items-center gap-3.5 px-5 py-4 transition-colors hover:bg-soft/60">
                <Avatar name={u.name} className="size-10" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-[15px] text-ink">{u.name}</b>
                    <Pill tone={u.role === 'owner' ? 'brand' : 'info'}>{u.role === 'owner' ? 'Owner' : 'Staff'}</Pill>
                    {!u.active ? (
                      <Pill tone="danger">Account Disabled</Pill>
                    ) : u.billing_allowed ? (
                      <Pill tone="ok">Billing Allowed</Pill>
                    ) : (
                      <Pill tone="warn">Billing Disallowed</Pill>
                    )}
                    {u.plan && (
                      <Pill tone="brand">
                        <Crown className="size-3" aria-hidden /> {plans.find(p => p.id === u.plan)?.label || u.plan}
                      </Pill>
                    )}
                    {win && <Pill tone={win.tone}>{win.label}</Pill>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12.5px] text-ink-2">
                    <span>{u.email}</span>
                    {u.phone && <span className="tnum">{prettyPhone(u.phone)}</span>}
                    {u.plan_started_at && u.plan_expires_at && (
                      <span className="tnum font-medium text-brand-800">
                        Plan: {formatDateTime(u.plan_started_at)} → {formatDateTime(u.plan_expires_at)}
                      </span>
                    )}
                    <span className="text-ink-3">
                      Last login: {u.last_login ? formatDateTime(u.last_login) : 'Never'}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    variant={u.billing_allowed ? 'secondary' : 'primary'}
                    size="sm"
                    loading={busyId === u.id}
                    icon={u.billing_allowed ? <Ban className="size-3.5 text-warn" /> : <CheckCircle2 className="size-3.5" />}
                    onClick={() => handleAllowOrDisallow(u)}
                  >
                    {u.billing_allowed ? 'Disallow Billing' : 'Allow Billing'}
                  </Button>
                  <Button variant="secondary" size="sm" icon={<Pencil className="size-3.5" />}
                    onClick={() => openDialog(<UserFormModal user={u} plans={plans} />)}>
                    Edit
                  </Button>
                  <Button variant="danger" size="sm" aria-label={`Delete ${u.name}`}
                    icon={<Trash2 className="size-3.5" />} onClick={() => remove(u)}>
                    Delete
                  </Button>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-[12px] text-ink-3">
        <ShieldCheck className="size-4 shrink-0 text-brand-700" aria-hidden />
        <span>Changes to user permissions, selected plans, or start dates take effect immediately in real time.</span>
      </div>
    </div>
  );
}
