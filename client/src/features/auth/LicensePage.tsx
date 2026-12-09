import { useState, type FormEvent } from 'react';
import { apiPost, legalUrl } from '@/api/client';
import { useSession } from '@/stores/session';
import { installId } from '@/lib/device';
import { ArrowLeft } from 'lucide-react';
import { Button, Field, FormError } from '@/components/ui';
import { toast } from '@/lib/notify';
import type { AuthPayload, License } from '@/types/api';
import { AuthHeader, AuthLayout, AuthSteps } from './AuthLayout';
import { ShopMark } from '@/features/print/ShopMark';

/** "shm 7k2p 9qxm 4tda" → "7K2P-9QXM-4TDA" once complete; anything else is only upper-cased */
const fmtKey = (v: string) => {
  let k = String(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (k.length === 15 && k.startsWith('SHM')) k = k.slice(3);
  return k.length === 12 ? k.match(/.{4}/g)!.join('-') : String(v).toUpperCase();
};
const keyChars = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SHM(?=.{12}$)/, '');

export function LicensePage() {
  const notice = useSession(s => s.notice);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (keyChars(key).length !== 12) { setErr('The key has 12 letters/numbers, like 7K2P-9QXM-4TDA'); return; }
    setBusy(true); setErr('');
    try {
      const d = await apiPost<AuthPayload & { license: License }>('license/activate', { key: key.trim(), install: installId() });
      const s = useSession.getState();
      s.apply(d);
      toast.success(`${d.license.shop} · ${d.license.plan_name} plan`);
      if (d.setup) s.showSetup(); else s.showLogin();
    } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };

  return (
    <AuthLayout>
      <AuthHeader plain icon={<ShopMark size="lg" />} title="License key" subtitle="Enter the license key you received" />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="License key">
          <input className="input h-12 text-center font-mono text-[19px] tracking-[.08em] uppercase" placeholder="XXXX-XXXX-XXXX" maxLength={30}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus value={key}
            onChange={e => setKey((e.nativeEvent as InputEvent).inputType === 'insertFromPaste' ? fmtKey(e.target.value) : e.target.value.toUpperCase())}
            onBlur={() => setKey(fmtKey(key))} />
        </Field>
        <FormError>{err || notice}</FormError>
        <Button type="submit" variant="primary" size="lg" block loading={busy}>{busy ? 'Checking…' : 'Continue'}</Button>
      </form>
      <button type="button" onClick={() => useSession.getState().showLogin()}
        className="mx-auto mt-3 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-brand-600 transition-colors hover:bg-brand-50 hover:text-brand-800">
        <ArrowLeft className="size-3.5" /> Back to login
      </button>
      <AuthSteps current={1} className="mt-4 justify-center" />
      <p className="mt-4 text-center text-[12px] leading-relaxed text-ink-3">The key is on the WhatsApp / Telegram message you received. One key works for all your shop's phones and computers.</p>
      <a className="mt-3 block text-center text-[12px] text-ink-3 underline-offset-2 hover:underline" href={legalUrl()} target="_blank" rel="noopener">Terms · Privacy · Refund · Contact</a>
    </AuthLayout>
  );
}
