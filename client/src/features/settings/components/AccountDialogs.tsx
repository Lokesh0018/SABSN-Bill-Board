import { useState } from 'react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, Notice, PasswordInput, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { cleanPhone } from '@/lib/format';
import { savedEmail } from '@/lib/device';
import { errorText, toast } from '@/lib/notify';
import type { Settings } from '@/types/api';

export function ChangePasswordDialog() {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    if (f.next !== f.again) return setErr('The two new passwords are different.');
    setBusy(true); setErr('');
    try { await apiPost('auth/password', { old: f.old, new: f.next }); closeDialog(); toast.success('Password changed'); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Change password" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <Field label="Old password"><PasswordInput data-autofocus maxLength={64} autoComplete="current-password" value={f.old} onChange={e => setF(x => ({ ...x, old: e.target.value }))} /></Field>
      <Field label="New password · 6 or more"><PasswordInput maxLength={64} autoComplete="new-password" value={f.next} onChange={e => setF(x => ({ ...x, next: e.target.value }))} /></Field>
      <Field label="New password again"><PasswordInput maxLength={64} autoComplete="new-password" value={f.again} onChange={e => setF(x => ({ ...x, again: e.target.value }))} /></Field>
      <Notice>Other phones and computers are logged out and must use the new password. This one stays logged in.</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}

export function ChangePhoneDialog({ current }: { current: string }) {
  const [phone, setPhone] = useState(current);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ settings: Settings }>('auth/phone', { phone, password });
      useSession.getState().setSettings(d.settings);
      queryClient.invalidateQueries({ queryKey: ['account'] });
      closeDialog(); toast.success('Mobile number changed');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Change mobile number" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <Field label="New mobile number"><input className="input" data-autofocus type="tel" inputMode="numeric" maxLength={10} value={phone} onChange={e => setPhone(cleanPhone(e.target.value))} /></Field>
      <Field label="Your password"><PasswordInput maxLength={64} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      <Notice>The shop's own mobile number. The bill phone changes too (if it was the same number).</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}

export function ChangeEmailDialog({ current }: { current: string }) {
  const [email, setEmail] = useState(current);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ email: string }>('auth/email', { email: email.trim().toLowerCase(), password });
      savedEmail.set(d.email);
      queryClient.invalidateQueries({ queryKey: ['account'] });
      closeDialog(); toast.success('Login email changed');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Change login email" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <Field label="New email address"><input className="input" data-autofocus type="email" inputMode="email" maxLength={120} spellCheck={false} autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} /></Field>
      <Field label="Your password"><PasswordInput maxLength={64} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      <Notice>Owner and staff log in with this email from now on. The password stays the same.</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}
