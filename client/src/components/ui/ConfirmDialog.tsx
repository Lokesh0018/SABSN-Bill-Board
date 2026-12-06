import { useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Modal, Spacer } from './Modal';
import { FormError } from './Field';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { errorText } from '@/lib/notify';

interface ConfirmProps {
  title: ReactNode;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown> | unknown;
}

function ConfirmDialog({ title, message, confirmLabel = 'Yes', danger, onConfirm }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try { await onConfirm(); closeDialog(); } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={title} size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Cancel</Button><Spacer /><Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={go}>{confirmLabel}</Button></>}>
      {message && <p className="text-[13.5px] leading-relaxed text-ink-2">{message}</p>}
      <FormError>{err}</FormError>
    </Modal>
  );
}

/** Replaces window.confirm(): a styled dialog that runs the action and shows its error. */
export const confirmAction = (p: ConfirmProps) => openDialog(<ConfirmDialog {...p} />);
