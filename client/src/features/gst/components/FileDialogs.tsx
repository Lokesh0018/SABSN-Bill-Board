import { useState } from 'react';
import { apiPost } from '@/api/client';
import { Button, Field, FormError, Modal, Notice, Spacer, confirmAction } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { today } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { refreshGst } from '../queries';

/** "I paid & filed": filed date, tax paid and the ARN. amountPaise is a suggestion. */
export function FileReturnDialog({ form, period, what, amountPaise }: { form: string; period: string; what: string; amountPaise: number }) {
  const [f, setF] = useState({ filed_on: today(), amount: (amountPaise / 100).toFixed(2), arn: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await apiPost('gst/filed', { form, period, filed_on: f.filed_on, arn: f.arn, amount_paid: f.amount });
      closeDialog(); toast.success('Marked as filed'); refreshGst();
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Mark as filed" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <Notice><b className="block">{what}</b>Fill this after you file on gst.gov.in.</Notice>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Filed on"><input className="input" type="date" value={f.filed_on} max={today()} onChange={e => setF(x => ({ ...x, filed_on: e.target.value }))} /></Field>
        <Field label="Tax paid ₹"><input className="input tnum" inputMode="decimal" value={f.amount} onChange={e => setF(x => ({ ...x, amount: e.target.value }))} /></Field>
      </div>
      <Field label="ARN (acknowledgement number, optional)">
        <input className="input uppercase placeholder:normal-case" maxLength={20} placeholder="e.g. AA371026123456X" value={f.arn} onChange={e => setF(x => ({ ...x, arn: e.target.value.toUpperCase() }))} />
      </Field>
      <FormError>{err}</FormError>
    </Modal>
  );
}

export const undoFiled = (form: string, period: string) => confirmAction({
  title: 'Undo "filed" for this return?', confirmLabel: 'Undo filed', danger: true,
  onConfirm: async () => { await apiPost('gst/unfile', { form, period }); toast('Marked as not filed'); refreshGst(); },
});

const RATES: [string, string][] = [['1.00', '1% · Traders and manufacturers (0.5% CGST + 0.5% SGST)'], ['5.00', '5% · Restaurants (2.5% CGST + 2.5% SGST)'], ['6.00', '6% · Service providers (3% CGST + 3% SGST)']];

export function RateDialog({ current }: { current: number | string }) {
  const [rate, setRate] = useState(Number(current).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true); setErr('');
    try { await apiPost('gst/settings', { comp_rate: rate }); closeDialog(); toast.success('Rate saved'); refreshGst(); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Composition tax rate" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <p className="text-[13px] text-ink-3">The rate you pay on your sales. Shops that sell goods (traders) pay 1%.</p>
      <div className="space-y-2">
        {RATES.map(([v, l]) => (
          <label key={v} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-[13.5px]', rate === v ? 'border-brand-700 bg-brand-50' : 'border-line')}>
            <input type="radio" name="comp-rate" className="accent-brand-700" checked={rate === v} onChange={() => setRate(v)} />{l}
          </label>
        ))}
      </div>
      <FormError>{err}</FormError>
    </Modal>
  );
}
