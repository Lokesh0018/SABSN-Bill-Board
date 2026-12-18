import { useState, type FormEvent } from 'react';
import {
  ArrowRight, CheckCircle2, KeyRound, Loader2, LogIn, Mail, MessageSquare, Send, ShieldCheck, UserRound,
} from 'lucide-react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { installId, savedEmail } from '@/lib/device';
import { Button, Field, FormError, Modal, PasswordInput, Spacer } from '@/components/ui';
import { errorText, toast } from '@/lib/notify';
import type { AuthPayload } from '@/types/api';
import { AuthLayout } from './AuthLayout';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ForgotPasswordModal({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setErr('Enter a valid login email address.');
    if (message.trim().length < 4) return setErr('Write a short message for the administrator.');
    setBusy(true); setErr('');
    try {
      await apiPost('auth/forgot-password', { email: em, name: name.trim(), message: message.trim() });
      setSent(true);
      toast.success('Reset request sent to the administrator');
    } catch (e2) {
      setErr(errorText(e2));
    }
    setBusy(false);
  };

  if (sent) {
    return (
      <Modal
        title="Request sent to Admin"
        size="sm"
        onClose={() => closeDialog()}
        footer={<><Spacer /><Button variant="primary" onClick={() => closeDialog()}>Back to Login</Button></>}
      >
        <div className="flex flex-col items-center py-3 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-ok-soft text-ok" aria-hidden>
            <CheckCircle2 className="size-7" />
          </span>
          <h4 className="mt-3.5 text-[17px] font-bold text-ink">Message delivered to Admin Portal</h4>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
            The administrator has received your password reset request for <b className="text-ink">{email.trim().toLowerCase()}</b>.
            Once they reset it, sign in using the new password they share with you.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Request password reset"
      subtitle="Send a message to the administrator to reset your login password."
      size="md"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" loading={busy} icon={<Send className="size-4" />} onClick={() => send()}>
            Send Message to Admin
          </Button>
        </>
      }
    >
      <form onSubmit={send} className="space-y-3.5">
        <div className="flex items-start gap-2.5 rounded-2xl border border-brand-200/70 bg-brand-50/70 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden />
          <span>Your message goes directly to the Admin Portal so the administrator can verify your identity and set a new password.</span>
        </div>

        <Field label="Login Email *">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              data-autofocus={!initialEmail}
              className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white"
              type="email"
              inputMode="email"
              maxLength={120}
              placeholder="name@gmail.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              spellCheck={false}
              autoCapitalize="none"
            />
          </div>
        </Field>

        <Field label="Your Name or Contact · optional">
          <div className="relative">
            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white"
              maxLength={80}
              placeholder="e.g. Ramesh (Counter 1 · 98480 12345)"
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </div>
        </Field>

        <Field label="Message to Administrator *" hint="Explain which account needs a reset and where to share the new password">
          <div className="relative">
            <MessageSquare className="pointer-events-none absolute left-3.5 top-3 size-4 text-ink-3" aria-hidden />
            <textarea
              data-autofocus={!!initialEmail}
              className="input min-h-[92px] rounded-xl bg-panel/60 pl-10 pt-2.5 focus:bg-white"
              rows={3}
              maxLength={400}
              placeholder="e.g. Forgot my login password. Please reset it and message me on WhatsApp."
              value={message}
              onChange={e => setMessage(e.target.value)}
            />
          </div>
        </Field>

        <FormError>{err}</FormError>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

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
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-cta text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>

      {/* Restyled Forgot Password Card */}
      <div className="mt-7 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-soft/80 px-4 py-3.5 transition-colors duration-150 hover:border-brand-300">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-700/10 text-brand-700" aria-hidden>
          <KeyRound className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-bold leading-tight text-ink">Forgot your password?</div>
          <div className="mt-0.5 text-[12px] text-ink-3">Send a message to the administrator to reset it.</div>
        </div>
        <button type="button" onClick={() => openDialog(<ForgotPasswordModal initialEmail={email.trim().toLowerCase()} />)}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-brand-700/35 bg-white px-3.5 text-[12.5px] font-semibold text-brand-800 shadow-sm transition-colors duration-150 hover:bg-brand-50">
          <Send className="size-3.5" aria-hidden /> Ask Admin
        </button>
      </div>
    </AuthLayout>
  );
}
