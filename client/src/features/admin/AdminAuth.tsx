import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BellRing, CheckCircle2, Loader2, Lock, Mail, QrCode, ShieldCheck, UserCheck } from 'lucide-react';
import { apiPost } from '@/api/client';
import { Field, FormError, PasswordInput } from '@/components/ui';
import { BRAND, LOGO_ALT, LOGO_IMG } from '@/lib/logo';
import { installId } from '@/lib/device';
import { useAdminSession, type AdminUser } from './adminStore';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ADMIN_FEATURES: [typeof QrCode, string][] = [
  [QrCode, 'Set & update your UPI ID and package pricing'],
  [BellRing, 'Instant payment notifications with UTR references'],
  [CheckCircle2, 'Verify payments & approve access in one click'],
  [ShieldCheck, 'Automatic package timer & expiry enforcement'],
];

function AdminAuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-panel lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-3 lg:bg-frame lg:p-3">
      {/* brand panel (desktop) — identical Nursery theme */}
      <section className="relative hidden flex-col overflow-hidden rounded-[28px] bg-hero-deep p-10 text-white lg:flex xl:p-14">
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 600 800" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth="1">
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M -40 ${520 + i * 18} C 160 ${420 + i * 20}, 340 ${760 - i * 10}, 640 ${440 + i * 22}`} />)}
        </svg>
        <div className="relative flex items-center gap-3">
          <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="44px" alt="" className="size-11 rounded-full bg-white object-contain" />
          <div className="leading-tight">
            <div className="text-[16px] font-bold">{BRAND.short}</div>
            <div className="text-[12px] text-white/60">Admin Control Center</div>
          </div>
        </div>
        <div className="relative mt-auto">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 text-[11.5px] font-semibold uppercase tracking-wider text-leaf-200 ring-1 ring-white/20">
            <ShieldCheck className="size-3.5" aria-hidden /> Platform Administration
          </span>
          <h2 className="mt-4 max-w-[520px] text-[36px] font-bold leading-[1.08] tracking-tight xl:text-[42px]">
            UPI Verification &amp; Access Control
          </h2>
          <p className="mt-3 max-w-[460px] text-[15px] leading-relaxed text-white/75">
            Manage your UPI payment details, verify billboard user UTR notifications, and control application access timelines.
          </p>
          <ul className="mt-7 grid gap-2.5 text-[14px] text-white/90">
            {ADMIN_FEATURES.map(([Icon, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/12 ring-1 ring-white/20"><Icon className="size-4" /></span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-10 text-[12px] text-white/45">SABSN Billing · Admin Portal</p>
      </section>

      {/* form panel */}
      <section className="flex min-h-dvh flex-col items-center justify-center gap-6 p-4 py-8 lg:min-h-0 lg:rounded-[28px] lg:bg-panel">
        <div className="flex flex-col items-center text-center lg:hidden">
          <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes="72px" alt={LOGO_ALT} width={72} height={72} className="size-[72px] rounded-full bg-white object-contain shadow-[0_10px_30px_rgba(11,63,43,.2)]" />
          <div className="mt-3 text-[20px] font-bold leading-tight tracking-tight text-ink">{BRAND.short} Admin</div>
          <div className="text-[12.5px] text-ink-3">UPI Verification &amp; Access Control</div>
        </div>
        <div className="w-full max-w-[440px] rounded-[28px] bg-white p-6 shadow-[0_1px_2px_rgba(16,40,28,.04),0_20px_50px_rgba(16,40,28,.08)] sm:p-9">
          {children}
        </div>
        <footer className="text-center text-[12px] text-ink-3">
          <a href="/" className="inline-flex items-center gap-1 font-semibold text-brand-800 underline-offset-2 hover:underline">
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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
      apply(d);
    } catch (e2) {
      setErr((e2 as Error).message);
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="mb-7">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-700/25 bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-800">
          <Lock className="size-3.5" aria-hidden /> Admin Portal
        </span>
        <h1 className="mt-4 text-[30px] font-bold leading-tight tracking-tight text-ink">Admin sign in</h1>
        <p className="mt-1.5 text-[14px] text-ink-3">Verify UPI payments, configure packages, and manage access.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Admin email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <input className="input h-12 rounded-full bg-panel pl-11 text-[15px] focus:bg-white" type="email" inputMode="email"
              maxLength={120} autoComplete="username" placeholder="admin@example.com" value={email}
              onChange={e => setEmail(e.target.value)} autoFocus spellCheck={false} autoCapitalize="none" />
          </div>
        </Field>
        <Field label="Password">
          <PasswordInput className="h-12 rounded-full bg-panel pl-4 text-[15px] focus:bg-white" maxLength={64}
            autoComplete="current-password" placeholder="Admin password" value={password} onChange={e => setPassword(e.target.value)} />
        </Field>
        <FormError>{err || notice}</FormError>
        <button type="submit" disabled={busy}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-cta text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
          {busy ? 'Signing in…' : 'Sign in to Admin'}
        </button>
      </form>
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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!name.trim()) return setErr('Enter an admin name.');
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid email address.');
    if (password.length < 8 || !/\p{L}/u.test(password) || !/\d/.test(password)) {
      return setErr('Password needs at least 8 characters with letters and numbers.');
    }
    if (password !== confirm) return setErr('Passwords do not match.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ admin: AdminUser; csrf: string }>('admin/setup', { name: name.trim(), email: em, password, install: installId() });
      apply(d);
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  return (
    <AdminAuthShell>
      <div className="mb-6">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-700/25 bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-800">
          <UserCheck className="size-3.5" aria-hidden /> First-time Admin Setup
        </span>
        <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-tight text-ink">Create Admin account</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">Set up the administrator login separate from the shop owner login.</p>
      </div>
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Field label="Admin name">
          <input className="input h-11 rounded-xl" maxLength={60} value={name} onChange={e => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Admin email" hint="Must be different from the shop owner login email">
          <input className="input h-11 rounded-xl" type="email" inputMode="email" maxLength={120} placeholder="admin@example.com"
            value={email} onChange={e => setEmail(e.target.value)} spellCheck={false} autoCapitalize="none" />
        </Field>
        <Field label="Password" hint="8+ characters with letters and numbers">
          <PasswordInput className="h-11 rounded-xl" maxLength={64} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
        </Field>
        <Field label="Confirm password">
          <PasswordInput className="h-11 rounded-xl" maxLength={64} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
        </Field>
        <FormError>{err}</FormError>
        <button type="submit" disabled={busy}
          className="mt-1 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-cta text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
          {busy ? 'Creating admin…' : 'Create Admin Account'}
        </button>
      </form>
    </AdminAuthShell>
  );
}
