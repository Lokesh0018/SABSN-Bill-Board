import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Loader2, LogIn, Mail } from 'lucide-react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { installId, savedEmail } from '@/lib/device';
import { Field, FormError, PasswordInput } from '@/components/ui';
import type { AuthPayload } from '@/types/api';
import { AuthLayout } from './AuthLayout';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The first screen on every phone and computer once the owner login exists
 * (the email is remembered on this device).
 */
export function LoginPage() {
  const notice = useSession(s => s.notice);
  const [email, setEmail] = useState(savedEmail.get());
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setErr('Type your email address, like name@gmail.com');
    if (!password) return setErr('Type your password.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<AuthPayload>('auth/login', { email: em, password, install: installId() });
      savedEmail.set(em);
      const s = useSession.getState();
      s.apply(d);
      s.enterApp();
    } catch (e2) { setErr((e2 as Error).message); setPassword(''); setBusy(false); }
  };

  return (
    <AuthLayout>
      <div className="mb-7">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-700/25 bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-800">
          <LogIn className="size-3.5" aria-hidden /> Owner &amp; staff login
        </span>
        <h1 className="mt-4 text-[32px] font-bold leading-tight tracking-tight text-ink">Welcome back</h1>
        <p className="mt-1.5 text-[14.5px] text-ink-3">Log in to see today's sales and make bills.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email address">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <input className="input h-12 rounded-full bg-panel pl-11 text-[15px] focus:bg-white" type="email" inputMode="email" maxLength={120} autoComplete="username" placeholder="name@gmail.com"
              value={email} onChange={e => setEmail(e.target.value)} autoFocus={!email} spellCheck={false} autoCapitalize="none" />
          </div>
        </Field>
        <Field label="Password">
          <PasswordInput className="h-12 rounded-full bg-panel pl-4 text-[15px] focus:bg-white" maxLength={64} autoComplete="current-password" placeholder="Your password"
            value={password} onChange={e => setPassword(e.target.value)} autoFocus={!!email} />
        </Field>
        <FormError>{err || notice}</FormError>
        <button type="submit" disabled={busy}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <div className="mt-7 flex items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-[12.5px] leading-relaxed text-ink-3">
        <KeyRound className="size-4 shrink-0 text-brand-700" aria-hidden />
        Forgot the password? Ask the administrator to reset it.
      </div>
    </AuthLayout>
  );
}
