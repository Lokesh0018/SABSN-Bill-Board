import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, CircleCheck, KeyRound, LockKeyhole, Store } from 'lucide-react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { cleanPhone } from '@/lib/format';
import { savedEmail } from '@/lib/device';
import { cn } from '@/lib/cn';
import { Button, Field, FormError, PasswordInput } from '@/components/ui';
import { ShopMark } from '@/features/print/ShopMark';
import { toast } from '@/lib/notify';
import type { AuthPayload } from '@/types/api';
import { AuthLayout, AuthSteps } from './AuthLayout';

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="mb-3 flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-700">{icon}</span>
        <span><b className="block text-[14px] leading-tight">{title}</b><small className="text-[12px] text-ink-3">{hint}</small></span>
      </legend>
      {children}
    </fieldset>
  );
}

/**
 * First time on this shop: one screen. The shop name comes from SHM Technologies; the owner adds
 * email + mobile + password + address (+ GSTIN). After an admin login reset: reset code + email + mobile + new password.
 * Laid out in two columns so the whole form fits a laptop screen without scrolling.
 */
export function SetupPage() {
  const { settings, loginReset: reset } = useSession();
  const [f, setF] = useState({ code: '', email: '', phone: '', password: '', password2: '', address: '', gstin: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  const match = f.password2.length > 0 && f.password === f.password2;
  const mismatch = f.password2.length >= f.password.length && f.password2.length > 0 && !match;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const phone = cleanPhone(f.phone);
    const email = f.email.trim().toLowerCase();
    if (reset && !/^\d{6}$/.test(f.code.trim())) return setErr('Type the 6-digit reset code from SHM Technologies.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setErr('Type the email address you will log in with.');
    if (phone.length !== 10) return setErr('Type your 10-digit mobile number.');
    if (f.password.length < 6) return setErr('The password needs at least 6 letters or numbers.');
    if (f.password !== f.password2) return setErr('The two passwords are different.');
    if (!reset && f.address.trim().length < 5) return setErr('Please type the shop address.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<AuthPayload>('auth/setup', {
        email, phone, password: f.password, code: reset ? f.code.trim() : '', address: reset ? '' : f.address, gstin: reset ? '' : f.gstin,
      });
      savedEmail.set(email);
      const s = useSession.getState();
      s.apply({ ...d, login_reset: false });
      toast.success(reset ? 'New password saved' : d.license && d.license.state === 'new' ? 'Login saved. Now pick your plan.' : `${d.settings?.shop_name || 'Your shop'} is ready. Add your products and start billing!`);
      s.enterApp();
    } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };

  const login = (
    <Section icon={<LockKeyhole className="size-4" />} title="Your login" hint="Owner and staff use these on every device">
      {reset && (
        <Field label="Reset code from SHM Technologies">
          <input className="input tnum tracking-[.3em]" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="6-digit code"
            value={f.code} onChange={e => setF(v => ({ ...v, code: e.target.value.replace(/\D/g, '') }))} autoFocus />
        </Field>
      )}
      <Field label="Login email">
        <input className="input" type="email" inputMode="email" maxLength={120} autoComplete="username" placeholder="name@gmail.com" spellCheck={false} autoCapitalize="none"
          value={f.email} onChange={set('email')} autoFocus={!reset} />
      </Field>
      <Field label="Mobile number" hint="Printed on bills">
        <input className="input tnum" type="tel" inputMode="numeric" maxLength={10} autoComplete="tel" placeholder="10-digit mobile number"
          value={f.phone} onChange={e => setF(v => ({ ...v, phone: cleanPhone(e.target.value) }))} />
      </Field>
      <Field label="Password" hint="6 or more letters or numbers">
        <PasswordInput maxLength={64} autoComplete="new-password" value={f.password} onChange={set('password')} />
      </Field>
      <Field label="Confirm password" error={mismatch ? 'The two passwords are different' : undefined}
        hint={match ? <span className="inline-flex items-center gap-1 font-medium text-ok"><CircleCheck className="size-3.5" />Passwords match</span> : undefined}>
        <PasswordInput maxLength={64} autoComplete="new-password" value={f.password2} onChange={set('password2')}
          className={cn(mismatch && 'border-danger/60', match && 'border-ok/50')} />
      </Field>
    </Section>
  );

  return (
    <AuthLayout size={reset ? 'sm' : 'md'}>
      <form onSubmit={submit} noValidate>
        <header className={cn('mb-6 flex gap-4', reset ? 'flex-col items-center text-center' : 'items-center')}>
          <ShopMark size="md" className="size-14" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[22px] font-extrabold leading-tight text-brand-800 sm:text-[24px]">
              {reset ? 'Set a new password' : `Welcome to ${settings.shop_name || 'SABSN'}`}
            </h1>
            <p className="mt-0.5 text-[13px] text-ink-3">{reset ? 'Your login was reset. Type the code and choose a new password.' : 'Set up your shop in one step.'}</p>
          </div>
          {!reset && <AuthSteps current={2} className="hidden md:flex" />}
        </header>

        {reset ? login : (
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
            {login}
            <Section icon={<Store className="size-4" />} title="Shop details" hint="Printed on every bill">
              <Field label="Shop name" hint="Set by SHM Technologies">
                <div className="relative">
                  <input className="input pr-9 font-semibold" value={settings.shop_name || ''} readOnly tabIndex={-1} aria-readonly="true" />
                  <KeyRound className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
                </div>
              </Field>
              <Field label="Shop address">
                <textarea className="input !min-h-[88px] resize-none" maxLength={255} rows={3} placeholder="Door no, street, area, city, PIN code"
                  value={f.address} onChange={set('address')} />
              </Field>
              <Field label={<>GSTIN <span className="font-normal text-ink-3">· optional</span></>} hint="Leave empty if your shop has no GST">
                <input className="input uppercase placeholder:normal-case tnum" maxLength={15} placeholder="15-character GST number" value={f.gstin}
                  onChange={e => setF(v => ({ ...v, gstin: e.target.value.toUpperCase().replace(/\s/g, '') }))} />
              </Field>
            </Section>
          </div>
        )}

        <div className="mt-5"><FormError>{err}</FormError></div>
        <footer className={cn('mt-5 flex flex-col-reverse gap-3 border-t border-line pt-5', !reset && 'md:flex-row md:items-center md:justify-between')}>
          <p className="text-[12px] leading-relaxed text-ink-3 md:max-w-[380px]">
            Your staff log in with the same email and password. You can change everything later in Settings.
          </p>
          <Button type="submit" variant="primary" size="lg" loading={busy} className={cn(!reset && 'md:min-w-[200px]')} block={reset}>
            {reset ? 'Save and log in' : <>Start billing <ArrowRight className="size-4" /></>}
          </Button>
        </footer>
      </form>
    </AuthLayout>
  );
}
