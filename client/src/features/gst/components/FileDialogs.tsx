import { useState } from 'react';
import { CalendarCheck2, Check, Percent } from 'lucide-react';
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
      footer={<><Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" className="h-11 md:h-10" icon={<Check className="size-4" />} loading={busy} onClick={save}>Save</Button></>}>
      <Notice tone="info" icon={<CalendarCheck2 className="size-4" />}><b className="block">{what}</b>Fill this after you file on gst.gov.in.</Notice>
      <div className="grid gap-3 min-[360px]:grid-cols-2">
        <Field label="Filed on"><input className="input" type="date" value={f.filed_on} max={today()} onChange={e => setF(x => ({ ...x, filed_on: e.target.value }))} /></Field>
        <Field label="Tax paid ₹"><input className="input tnum" inputMode="decimal" value={f.amount} onChange={e => setF(x => ({ ...x, amount: e.target.value }))} /></Field>
      </div>
      <Field label="ARN (acknowledgement number, optional)" hint="Shown on gst.gov.in after you file">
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
    <Modal title="Composition tax rate" subtitle="The rate you pay on your sales. Shops that sell goods (traders) pay 1%." onClose={() => closeDialog()}
      footer={<><Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" className="h-11 md:h-10" icon={<Percent className="size-4" />} loading={busy} onClick={save}>Save</Button></>}>
      <div className="space-y-2" role="radiogroup" aria-label="Composition tax rate">
        {RATES.map(([v, l]) => (
          <label key={v} className={cn('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-[13.5px] transition-colors focus-within:ring-4 focus-within:ring-leaf-500/25', rate === v ? 'border-brand-700 bg-brand-50' : 'border-line hover:bg-soft')}>
            <input type="radio" name="comp-rate" className="size-4 accent-brand-700" checked={rate === v} onChange={() => setRate(v)} />{l}
          </label>
        ))}
      </div>
      <FormError>{err}</FormError>
    </Modal>
  );
}
