import { useState, type FormEvent } from 'react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { cleanPhone } from '@/lib/format';
import { savedPhone } from '@/lib/device';
import { Button, Field, FormError, PasswordInput } from '@/components/ui';
import { ShopMark } from '@/features/print/ShopMark';
import type { AuthPayload } from '@/types/api';
import { AuthLayout } from './AuthLayout';

/** Owner and staff log in with the shop's mobile number + password (the mobile is remembered on this device). */
export function LoginPage() {
  const { notice, settings } = useSession();
  const [phone, setPhone] = useState(savedPhone.get());
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const p = cleanPhone(phone);
    if (p.length !== 10) return setErr('Type the 10-digit mobile number.');
    if (!password) return setErr('Type your password.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<AuthPayload>('auth/login', { phone: p, password });
      savedPhone.set(p);
      const s = useSession.getState();
      s.apply(d);
      s.enterApp();
    } catch (e2) { setErr((e2 as Error).message); setPassword(''); setBusy(false); }
  };

  return (
    <AuthLayout>
      <div className="mb-5 text-center">
        <ShopMark settings={settings} size="lg" className="mx-auto mb-3" />
        <h1 className="font-display text-[24px] font-extrabold leading-tight text-brand-700">{settings.shop_name || 'SHM Billing'}</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">Log in to your shop</p>
      </div>
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Field label="Mobile number">
          <input className="input h-11" type="tel" inputMode="numeric" maxLength={10} autoComplete="username" placeholder="10-digit mobile number"
            value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} autoFocus={!phone} />
        </Field>
        <Field label="Password">
          <PasswordInput className="h-11" maxLength={64} autoComplete="current-password" placeholder="Your password"
            value={password} onChange={e => setPassword(e.target.value)} autoFocus={!!phone} />
        </Field>
        <FormError>{err || notice}</FormError>
        <Button type="submit" variant="primary" size="lg" block loading={busy}>{busy ? 'Logging in…' : 'Log in'}</Button>
      </form>
      <p className="mt-5 text-center text-[12px] leading-relaxed text-ink-3">Staff use the same mobile number and password. Forgot the password? Ask SHM Technologies to reset your login.</p>
    </AuthLayout>
  );
}
