import { useState } from 'react';
import { apiPost } from '@/api/client';
import { Button, FormError, Modal, Notice, Segmented, Spacer, Switch } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { gstScheme } from '@/lib/gst';
import { pct, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Settings } from '@/types/api';

/** GST on bills (Regular GST shops): one switch, a rate, added on top or already inside the price. */
export function GstBillDialog() {
  const s = useSession(st => st.settings);
  const [on, setOn] = useState(!!s.bill_gst_on && Number(s.bill_gst_rate) > 0);
  const [rate, setRate] = useState(Number(s.bill_gst_rate) || 18);
  const [mode, setMode] = useState<'add' | 'incl'>(s.bill_gst_mode || 'add');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const ex = mode === 'add'
    ? { pay: 1000 + rate * 10, tax: rate * 10, own: 1000 }
    : { pay: 1000, tax: Math.round(100000 - (100000 * 100) / (100 + rate)) / 100, own: Math.round((100000 * 100) / (100 + rate)) / 100 };

  const save = async () => {
    const turningOn = on && rate > 0 && !(s.bill_gst_on && Number(s.bill_gst_rate) > 0);
    if (turningOn && gstScheme(s) !== 'regular') { setErr('GST on bills is only for Regular GST shops. Choose "Regular GST" in Settings → Shop profile first.'); return; }
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ settings: Partial<Settings> }>('settings/gst', { on: on && rate > 0, rate: String(rate), mode });
      useSession.getState().setSettings(d.settings);
      closeDialog();
      const n = { ...s, ...d.settings };
      toast.success(n.bill_gst_on ? `GST ${pct(Number(n.bill_gst_rate))}% ON from the next bill` : 'GST OFF from the next bill');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal title="GST on bills" size="lg" onClose={() => closeDialog()}
      footer={<><Button className="h-11 md:h-10" onClick={() => closeDialog()}>Close</Button><Spacer /><Button variant="primary" className="h-11 md:h-10" loading={busy} onClick={save}>Save</Button></>}>
      <Switch checked={on} onChange={v => { setOn(v); if (v && !rate) setRate(18); }} label="Add GST to bills"
        hint={on ? `GST ${pct(rate)}% will be added to bills` : 'Bills have no GST (Bill of Supply)'} />
      <div className={cn('space-y-3', !on && 'pointer-events-none opacity-45')}>
        <div><div className="label">GST rate</div>
          <Segmented value={rate} onChange={setRate} options={[0, 5, 12, 18, 28].map(r => ({ value: r, label: `${r}%` }))} /></div>
        <div><div className="label">The price you type on the bill…</div>
          <Segmented size="lg" value={mode} onChange={setMode} options={[
            { value: 'add', label: 'Has no GST', hint: 'GST is added on top' },
            { value: 'incl', label: 'Already has GST', hint: 'Customer pays the same price' },
          ]} /></div>
      </div>
      <div className="rounded-2xl border border-leaf-200 bg-leaf-50 p-4 text-[13px] text-ink-2">
        {!on || !rate ? <><b>No GST on bills.</b> The bill says <b>BILL OF SUPPLY</b> and the customer pays the price shown.</> : (
          <>
            <b className="text-ink">Example: you type ₹1,000 on the bill</b>
            <div className="mt-2 grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
              {[['Customer pays', ex.pay], ['GST to government', ex.tax], ["Owner's money", ex.own]].map(([k, v]) => (
                <span key={k as string} className="rounded-xl border border-line bg-surface p-2 text-[11.5px] text-ink-3">{k}<b className="tnum block text-[15px] text-ink">{rs(v as number)}</b></span>
              ))}
            </div>
            <small className="mt-2 block text-ink-3">Bill title becomes <b>TAX INVOICE</b> with CGST {pct(rate / 2)}% + SGST {pct(rate / 2)}% (IGST {pct(rate)}% for customers from another state).</small>
          </>
        )}
      </div>
      <Notice>Saved changes apply from the <strong>next bill</strong> on every phone and computer. Receipt, A4 bill, PDF and printer all follow. Old bills never change.</Notice>
      <FormError>{err}</FormError>
    </Modal>
  );
}
