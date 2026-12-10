import { useState, type FormEvent } from 'react';
import { LogIn, Mail } from 'lucide-react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { installId, savedEmail } from '@/lib/device';
import { Button, Field, FormError, PasswordInput } from '@/components/ui';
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
      <div className="mb-6">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-leaf-100 px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-[.08em] text-leaf-700">
          <LogIn className="size-3.5" /> Owner login
        </span>
        <h1 className="mt-3 font-display text-[28px] font-extrabold leading-tight text-brand-800">Welcome back</h1>
        <p className="mt-1 text-[14px] text-ink-3">Log in to see today's sales and make bills.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email address">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
            <input className="input h-12 pl-11 text-[15px]" type="email" inputMode="email" maxLength={120} autoComplete="username" placeholder="name@gmail.com"
              value={email} onChange={e => setEmail(e.target.value)} autoFocus={!email} spellCheck={false} autoCapitalize="none" />
          </div>
        </Field>
        <Field label="Password">
          <PasswordInput className="h-12 text-[15px]" maxLength={64} autoComplete="current-password" placeholder="Your password"
            value={password} onChange={e => setPassword(e.target.value)} autoFocus={!!email} />
        </Field>
        <FormError>{err || notice}</FormError>
        <Button type="submit" variant="primary" size="lg" block loading={busy} className="h-12 text-[15px]">{busy ? 'Logging in…' : 'Log in'}</Button>
      </form>
      <div className="mt-6 border-t border-line pt-4 text-center text-[12.5px] leading-relaxed text-ink-3">
        Forgot the password? Ask the administrator to reset it.
      </div>
    </AuthLayout>
  );
}
