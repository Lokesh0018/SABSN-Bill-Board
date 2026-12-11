import { useState } from 'react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, PasswordInput } from '@/components/ui';
import { closeDialog, replaceDialog } from '@/stores/dialogs';
import { useDialogs } from '@/stores/dialogs';
import { billNo } from '@/lib/bill';
import { errorText, toast } from '@/lib/notify';
import type { Bill } from '@/types/api';
import { BillViewDialog } from './BillViewDialog';

export function CancelBillDialog({ bill }: { bill: Bill }) {
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ bill: Bill }>('bills/cancel', { id: bill.id, password, reason });
      toast(`Sl. No. ${billNo(bill)} cancelled`);
      queryClient.invalidateQueries({ queryKey: ['bills'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['dues'] });   // a cancelled Pay later bill changes what the customer owes
      closeDialog();                                  // this dialog
      if (useDialogs.getState().stack.length) replaceDialog(<BillViewDialog bill={d.bill} />);   // the bill under it, now cancelled
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={`Cancel bill Sl. No. ${billNo(bill)}?`} size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Keep bill</Button><span className="flex-1" /><Button variant="danger" loading={busy} onClick={go}>Cancel bill</Button></>}>
      <Field label="Reason"><input className="input" data-autofocus maxLength={160} placeholder="e.g. customer changed mind" value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <Field label="Password"><PasswordInput maxLength={64} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      <p className="text-[12.5px] text-ink-3">The bill stays in the list, marked CANCELLED. Reports leave it out.</p>
      <FormError>{err}</FormError>
    </Modal>
  );
}
