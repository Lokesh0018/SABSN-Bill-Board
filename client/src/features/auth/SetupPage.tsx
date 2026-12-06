import { useState, type FormEvent } from 'react';
import { apiPost } from '@/api/client';
import { useSession } from '@/stores/session';
import { cleanPhone } from '@/lib/format';
import { savedPhone } from '@/lib/device';
import { Button, Field, FormError, PasswordInput } from '@/components/ui';
import { ShopMark } from '@/features/print/ShopMark';
import { toast } from '@/lib/notify';
import type { AuthPayload } from '@/types/api';
import { AuthLayout } from './AuthLayout';

/**
 * First time on this shop: one screen. The shop name comes from SHM Technologies; the owner adds
 * mobile + password + address (+ GSTIN). After an admin login reset: reset code + mobile + new password only.
 */
export function SetupPage() {
  const { settings, loginReset: reset } = useSession();
  const [f, setF] = useState({ code: '', phone: '', password: '', password2: '', address: '', gstin: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const phone = cleanPhone(f.phone);
    if (reset && !/^\d{6}$/.test(f.code.trim())) return setErr('Type the 6-digit reset code from SHM Technologies.');
    if (phone.length !== 10) return setErr('Type your 10-digit mobile number.');
    if (f.password.length < 6) return setErr('The password needs at least 6 letters or numbers.');
    if (f.password !== f.password2) return setErr('The two passwords are different.');
    if (!reset && f.address.trim().length < 5) return setErr('Please type the shop address.');
    setBusy(true); setErr('');
    try {
      const d = await apiPost<AuthPayload>('auth/setup', {
        phone, password: f.password, code: reset ? f.code.trim() : '', address: reset ? '' : f.address, gstin: reset ? '' : f.gstin,
      });
      savedPhone.set(phone);
      const s = useSession.getState();
      s.apply({ ...d, login_reset: false });
      toast.success(reset ? 'New password saved' : d.license && d.license.state === 'new' ? 'Login saved. Now pick your plan.' : `${d.settings?.shop_name || 'Your shop'} is ready. Add your products and start billing!`);
      s.enterApp();
    } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };

  return (
    <AuthLayout>
      <div className="mb-5 text-center">
        <ShopMark settings={settings} size="lg" className="mx-auto mb-3" />
        <h1 className="font-display text-[24px] font-extrabold leading-tight text-brand-700">{settings.shop_name || 'SHM Billing'}</h1>
        <p className="mt-1 text-[13.5px] text-ink-3">{reset ? 'Your login was reset. Set your mobile number and a new password.' : 'Welcome! Set up your shop in one step.'}</p>
      </div>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {reset ? (
          <Field label="Reset code from SHM Technologies">
            <input className="input" inputMode="numeric" maxLength={6} autoComplete="one-time-code" placeholder="6-digit code" value={f.code} onChange={set('code')} autoFocus />
          </Field>
        ) : (
          <Field label="Shop name"><input className="input" value={settings.shop_name || ''} readOnly tabIndex={-1} /></Field>
        )}
        <Field label="Mobile number · used to log in">
          <input className="input" type="tel" inputMode="numeric" maxLength={10} autoComplete="username" placeholder="10-digit mobile number"
            value={f.phone} onChange={e => setF(v => ({ ...v, phone: cleanPhone(e.target.value) }))} autoFocus={!reset} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Password · 6 or more"><PasswordInput maxLength={64} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
          <Field label="Type it again"><PasswordInput maxLength={64} autoComplete="new-password" value={f.password2} onChange={set('password2')} /></Field>
        </div>
        {!reset && (
          <>
            <Field label="Shop address · printed on bills">
              <textarea className="input" maxLength={255} rows={2} placeholder="Door no, street, area, city, PIN code" value={f.address} onChange={set('address')} />
            </Field>
            <Field label="GSTIN · optional">
              <input className="input uppercase placeholder:normal-case" maxLength={15} placeholder="Leave empty if you have no GST" value={f.gstin}
                onChange={e => setF(v => ({ ...v, gstin: e.target.value.toUpperCase().replace(/\s/g, '') }))} />
            </Field>
          </>
        )}
        <FormError>{err}</FormError>
        <Button type="submit" variant="primary" size="lg" block loading={busy}>{reset ? 'Save and log in' : 'Start billing'}</Button>
      </form>
      <p className="mt-4 text-center text-[12px] leading-relaxed text-ink-3">Your staff log in with the same mobile number and password. You can change everything later in Settings.</p>
    </AuthLayout>
  );
}
