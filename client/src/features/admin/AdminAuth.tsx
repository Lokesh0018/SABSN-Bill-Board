import { useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeft, ArrowRight, BellRing, Check, CheckCircle2, KeyRound, Loader2, Lock, Mail,
  QrCode, ShieldCheck, UserCheck, Users,
} from 'lucide-react';
import { apiPost } from '@/api/client';
import { Field, FormError, PasswordInput } from '@/components/ui';
import { BRAND, LOGO_ALT, LOGO_IMG } from '@/lib/logo';
import { installId } from '@/lib/device';
import { cn } from '@/lib/cn';
import { useAdminSession, type AdminUser } from './adminStore';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ADMIN_EMAIL_KEY = 'sabsn_admin_email';

function getSavedAdminEmail() {
  try { return localStorage.getItem(ADMIN_EMAIL_KEY) || ''; } catch { return ''; }
}
function saveAdminEmail(em: string) {
  try { localStorage.setItem(ADMIN_EMAIL_KEY, em); } catch { /* ignore */ }
}

const ADMIN_FEATURES: [typeof QrCode, string][] = [
  [QrCode, 'Configure UPI ID, QR & subscription packages'],
  [BellRing, 'Live alerts for UPI payments & password resets'],
  [CheckCircle2, 'Verify UTRs, approve, cancel & reverify access'],
  [Users, 'Create users with per-user billing & date control'],
];

/** Illustrative Admin preview cards on the left Nursery hero panel (no real data). */
function AdminPreview() {
  return (
    <div aria-hidden className="pointer-events-none mt-9 grid max-w-[460px] grid-cols-[1.15fr_1fr] gap-3">
      <div className="rounded-[22px] bg-white/95 p-4 text-ink shadow-[0_18px_40px_rgba(0,0,0,.25)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-bold text-ink">UPI Verification</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[10px] font-bold text-ok">
            <CheckCircle2 className="size-3" /> Approved
          </span>
        </div>
        <div className="mt-3.5 h-2.5 w-28 rounded-full bg-brand-800" />
        <div className="mt-2 h-2 w-20 rounded-full bg-line" />
        <div className="mt-4 flex items-center gap-2">
          <span className="h-6 flex-1 rounded-full bg-brand-800" />
          <span className="h-6 w-14 rounded-full bg-panel ring-1 ring-line" />
        </div>
      </div>

      <div className="flex flex-col justify-between gap-2 rounded-[22px] bg-white/10 p-4 ring-1 ring-white/15">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-full bg-leaf-500 text-brand-900">
            <ShieldCheck className="size-4" />
          </span>
          <span className="text-[12px] font-semibold text-white/90">Live Guard</span>
        </div>
        <div className="space-y-2">
          <div className="h-2.5 w-full rounded-full bg-leaf-300/60" />
          <div className="h-2.5 w-4/5 rounded-full bg-white/25" />
          <div className="h-2.5 w-3/5 rounded-full bg-white/20" />
        </div>
      </div>
    </div>
  );
}

function AdminAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-panel lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-3 lg:bg-frame lg:p-3">
      {/* Left Nursery hero panel (desktop) */}
      <section className="relative hidden flex-col overflow-hidden rounded-[28px] bg-hero-deep p-10 text-white lg:flex xl:p-14">
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 600 800" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth="1">
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M -40 ${520 + i * 18} C 160 ${420 + i * 20}, 340 ${760 - i * 10}, 640 ${440 + i * 22}`} />)}
        </svg>

        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="44px" alt="" className="size-11 rounded-full bg-white object-contain shadow-sm" />
            <div className="leading-tight">
              <div className="text-[16px] font-bold">{BRAND.short}</div>
              <div className="text-[12px] text-white/65">Admin Control Center</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-leaf-200 ring-1 ring-white/15">
            <Lock className="size-3" aria-hidden /> Isolated Auth
          </span>
        </div>

        <div className="relative mt-auto">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 text-[11.5px] font-semibold uppercase tracking-wider text-leaf-200 ring-1 ring-white/20">
            <ShieldCheck className="size-3.5" aria-hidden /> Platform Administration
          </span>
          <h2 className="mt-4 max-w-[520px] text-[36px] font-bold leading-[1.08] tracking-tight xl:text-[42px]">
            UPI Verification &amp; Access Control
          </h2>
          <p className="mt-3 max-w-[460px] text-[15px] leading-relaxed text-white/75">
            Verify billboard user payments, manage individual user billing access, and respond to password reset requests in real time.
          </p>
          <ul className="mt-6 grid gap-2.5 text-[13.5px] text-white/90">
            {ADMIN_FEATURES.map(([Icon, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/12 ring-1 ring-white/20"><Icon className="size-4" /></span>
                {t}
              </li>
            ))}
          </ul>
          <AdminPreview />
        </div>

        <p className="relative mt-9 text-[12px] text-white/50">SABSN Billing · Admin Portal</p>
      </section>

      {/* Right form panel */}
      <section className="flex min-h-dvh flex-col items-center justify-center gap-5 p-4 py-8 lg:min-h-0 lg:rounded-[28px] lg:bg-panel">
        {/* Compact mobile header */}
        <div className="flex w-full max-w-[460px] items-center gap-3.5 rounded-2xl bg-hero p-4 text-white shadow-hero lg:hidden">
          <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="48px" alt={LOGO_ALT} width={48} height={48} className="size-12 shrink-0 rounded-full bg-white object-contain" />
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-bold leading-tight">{BRAND.short} Admin</div>
            <div className="text-[12px] text-white/75">UPI Verification &amp; Access Control</div>
          </div>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 ring-1 ring-white/20" aria-hidden>
            <ShieldCheck className="size-4.5" />
          </span>
        </div>

        <div className="w-full max-w-[460px] rounded-[28px] border border-line-soft bg-white p-6 shadow-[0_1px_2px_rgba(16,40,28,.04),0_20px_50px_rgba(16,40,28,.08)] sm:p-9">
          {children}
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-4 text-center text-[12px] text-ink-3">
          <a href="/" className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-1.5 font-semibold text-brand-800 shadow-sm transition-colors duration-150 hover:bg-soft">
            <ArrowLeft className="size-3.5" aria-hidden /> Back to Bill Board App
          </a>
        </footer>
      </section>
    </div>
  );
}

export function AdminLoginPage() {
  const notice = useAdminSession(s => s.notice);
  const apply = useAdminSession(s => s.apply);
  const [email, setEmail] = useState(getSavedAdminEmail);
  const [password, setPassword] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setErr('Enter your admin email address.');
    if (!password) return setErr('Enter your password.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ admin: AdminUser; csrf: string }>('admin/login', { email: em, password, install: installId() });
      saveAdminEmail(em);
      apply(d);
    } catch (e2) {
      setErr((e2 as Error).message);
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="mb-6 border-b border-line-soft pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-700/25 bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-800">
            <Lock className="size-3.5" aria-hidden /> Admin Portal
          </span>
          <span className="text-[11.5px] font-semibold text-ink-3">Protected Access</span>
        </div>
        <h1 className="mt-4 text-[30px] font-bold leading-tight tracking-tight text-ink">Admin sign in</h1>
        <p className="mt-1.5 text-[14px] text-ink-3">Verify UPI payments, manage users, and control billing access.</p>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Admin email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              className="input h-12 rounded-full bg-panel pl-11 text-[15px] focus:bg-white"
              type="email"
              inputMode="email"
              maxLength={120}
              autoComplete="username"
              placeholder="admin@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoFocus={!email}
              spellCheck={false}
              autoCapitalize="none"
            />
          </div>
        </Field>

        <Field label="Password" hint={capsLock ? <span className="font-semibold text-warn">Caps Lock is on</span> : undefined}>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-4 top-1/2 z-10 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <PasswordInput
              className="h-12 rounded-full bg-panel pl-11 text-[15px] focus:bg-white"
              maxLength={64}
              autoComplete="current-password"
              placeholder="Admin password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyUp={e => setCapsLock(e.getModifierState('CapsLock'))}
              autoFocus={!!email}
            />
          </div>
        </Field>

        <FormError>{err || notice}</FormError>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-cta text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
          {busy ? 'Signing in…' : 'Sign in to Admin'}
        </button>
      </form>

      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-line bg-soft/80 px-4 py-3 text-[12px] leading-relaxed text-ink-2">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-700/10 text-brand-700" aria-hidden>
          <ShieldCheck className="size-4" />
        </span>
        <div>
          <b className="block text-ink">Separate admin session</b>
          <span>Signing in here stays isolated from shop billing logins. CLI recovery: <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-line">npm run set-admin</code></span>
        </div>
      </div>
    </AdminAuthShell>
  );
}

export function AdminSetupPage() {
  const apply = useAdminSession(s => s.apply);
  const [name, setName] = useState('Administrator');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const hasLen = [...password].length >= 8;
  const hasMix = /\p{L}/u.test(password) && /\d/.test(password);
  const matches = password !== '' && password === confirm;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!name.trim()) return setErr('Enter an admin name.');
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid email address.');
    if (!hasLen || !hasMix) return setErr('Password needs at least 8 characters with letters and numbers.');
    if (!matches) return setErr('Passwords do not match.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ admin: AdminUser; csrf: string }>('admin/setup', { name: name.trim(), email: em, password, install: installId() });
      saveAdminEmail(em);
      apply(d);
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="mb-5 border-b border-line-soft pb-4">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-700/25 bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-800">
          <UserCheck className="size-3.5" aria-hidden /> First-time Admin Setup
        </span>
        <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-tight text-ink">Create Admin account</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">Set up administrator credentials separate from the shop owner login.</p>
      </div>

      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Field label="Admin name">
          <div className="relative">
            <UserCheck className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <input className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white" maxLength={60} value={name} onChange={e => setName(e.target.value)} autoFocus />
          </div>
        </Field>

        <Field label="Admin email" hint="Must be different from the shop owner login email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <input className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white" type="email" inputMode="email" maxLength={120} placeholder="admin@example.com"
              value={email} onChange={e => setEmail(e.target.value)} spellCheck={false} autoCapitalize="none" />
          </div>
        </Field>

        <Field label="Password">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <PasswordInput className="h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white" maxLength={64} autoComplete="new-password" placeholder="Minimum 8 characters" value={password} onChange={e => setPassword(e.target.value)} />
          </div>
        </Field>

        <Field label="Confirm password">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <PasswordInput className="h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white" maxLength={64} autoComplete="new-password" placeholder="Re-enter password" value={confirm} onChange={e => setConfirm(e.target.value)} />
          </div>
        </Field>

        <div className="flex flex-wrap gap-2 text-[11.5px]">
          <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold', hasLen ? 'bg-ok-soft text-ok' : 'bg-line-soft text-ink-3')}>
            <Check className="size-3" aria-hidden /> 8+ chars
          </span>
          <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold', hasMix ? 'bg-ok-soft text-ok' : 'bg-line-soft text-ink-3')}>
            <Check className="size-3" aria-hidden /> Letters &amp; numbers
          </span>
          <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold', matches ? 'bg-ok-soft text-ok' : 'bg-line-soft text-ink-3')}>
            <Check className="size-3" aria-hidden /> Passwords match
          </span>
        </div>

        <FormError>{err}</FormError>

        <button
          type="submit"
          disabled={busy}
          className="mt-1 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-cta text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
          {busy ? 'Creating admin…' : 'Create Admin Account'}
        </button>
      </form>
    </AdminAuthShell>
  );
}
