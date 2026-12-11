import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, Notice, PasswordInput } from '@/components/ui';
import { closeAllDialogs, closeDialog } from '@/stores/dialogs';
import { billNo } from '@/lib/bill';
import { dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import type { Bill, BillRow } from '@/types/api';

type Target = Pick<Bill | BillRow, 'id' | 'sl_no' | 'bill_no' | 'date' | 'total'> & { name: string };

/** Delete a bill for good (owner + password). Cancel is offered as the safer choice. */
export function DeleteBillDialog({ bill, onCancelInstead }: { bill: Target; onCancelInstead?: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    if (!password) return setErr('Type your password to delete.');
    setBusy(true); setErr('');
    try {
      await apiPost('bills/delete', { id: bill.id, password });
      toast.success(`Sl. No. ${billNo(bill)} deleted`);
      for (const k of ['bills', 'dashboard', 'reports', 'dues', 'gstins']) queryClient.invalidateQueries({ queryKey: [k] });
      closeAllDialogs();   // this dialog and the bill under it (it no longer exists)
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={`Delete bill Sl. No. ${billNo(bill)}?`} size="sm" onClose={() => closeDialog()}
      footer={<>
        <Button onClick={() => closeDialog()}>Keep bill</Button>
        <span className="flex-1" />
        <Button variant="danger" loading={busy} onClick={go}>Delete for good</Button>
      </>}>
      <div className="rounded-xl border border-line bg-soft px-3.5 py-2.5 text-[13px]">
        <b>{bill.name}</b> · {dmy(bill.date)} · <b className="tnum">{rs(bill.total)}</b>
      </div>
      <Notice tone="danger" icon={<AlertTriangle className="size-4" />}>
        This removes the bill and its products <b>permanently</b>. It disappears from Bills, Reports, GST and Pay later. It cannot be undone.
      </Notice>
      {onCancelInstead && (
        <p className="text-[12.5px] text-ink-3">
          Want to keep a record? <button type="button" onClick={onCancelInstead} className="cursor-pointer font-semibold text-brand-700 underline">Cancel the bill instead</button> — it stays in the list marked CANCELLED.
        </p>
      )}
      <Field label="Your password"><PasswordInput data-autofocus maxLength={64} autoComplete="current-password" value={password}
        onChange={e => setPassword(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go(); }} /></Field>
      <FormError>{err}</FormError>
    </Modal>
  );
}
