import { useState, type FormEvent } from 'react';
import { CheckCircle2, Crown, QrCode, Save } from 'lucide-react';
import { Button, Field, FormError, PageHeader, Pill } from '@/components/ui';
import { cn } from '@/lib/cn';
import { errorText, toast } from '@/lib/notify';
import { rs } from '@/lib/format';
import { UpiQr, buildUpiUri } from '@/features/subscription/SubscriptionSection';
import { adminSavePlans, adminSaveUpi, type AdminOverview, type AdminPlan } from './queries';

export function AdminUpiPlansTab({ overview }: { overview: AdminOverview }) {
  const [upiId, setUpiId] = useState(overview.upi.upi_id);
  const [upiName, setUpiName] = useState(overview.upi.upi_name || 'SABSN Billing');
  const [payNote, setPayNote] = useState(overview.upi.pay_note);
  const [upiBusy, setUpiBusy] = useState(false);
  const [upiErr, setUpiErr] = useState('');

  const [plans, setPlans] = useState<AdminPlan[]>(overview.plans);
  const [previewPlanId, setPreviewPlanId] = useState(overview.plans.find(p => p.active)?.id || overview.plans[0]?.id || 'monthly');
  const [planBusy, setPlanBusy] = useState(false);
  const [planErr, setPlanErr] = useState('');

  const saveUpi = async (e: FormEvent) => {
    e.preventDefault();
    if (upiBusy) return;
    setUpiBusy(true); setUpiErr('');
    try {
      await adminSaveUpi({ upi_id: upiId.trim(), upi_name: upiName.trim(), pay_note: payNote.trim() });
      toast.success('UPI payment details saved. The bill board user now sees this UPI ID & QR.');
    } catch (e2) { setUpiErr(errorText(e2)); }
    setUpiBusy(false);
  };

  const updatePlan = (idx: number, patch: Partial<AdminPlan>) => {
    setPlans(list => list.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const savePlans = async (e: FormEvent) => {
    e.preventDefault();
    if (planBusy) return;
    setPlanBusy(true); setPlanErr('');
    try {
      await adminSavePlans(plans);
      toast.success('Subscription package prices & durations updated');
    } catch (e2) { setPlanErr(errorText(e2)); }
    setPlanBusy(false);
  };

  const previewPlan = plans.find(p => p.id === previewPlanId) || plans.find(p => p.active) || plans[0];
  const samplePrice = previewPlan?.price || 999;
  const previewValid = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/.test(upiId.trim());
  const previewUri = previewValid
    ? buildUpiUri({ upi_id: upiId.trim(), upi_name: upiName.trim() || 'SABSN Billing', pay_note: payNote.trim(), configured: true }, samplePrice, previewPlan?.label || 'SABSN Plan')
    : '';

  return (
    <div className="space-y-5">
      <PageHeader
        title="UPI ID & Packages"
        subtitle="Configure the UPI ID where the shop pays and customize package prices."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* UPI Configuration Form */}
        <form onSubmit={saveUpi} className="card space-y-4 p-5 md:p-7">
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-700/10 text-brand-700"><QrCode className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[18px] font-bold text-ink">Admin UPI Payment Details</h2>
              <p className="text-[13px] text-ink-3">Displayed as a scannable QR code and copyable UPI ID to the billboard user.</p>
            </div>
            <Pill tone={overview.upi.configured ? 'ok' : 'warn'}>{overview.upi.configured ? 'Configured' : 'Not set'}</Pill>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="UPI ID *" hint="Example: yourname@okicici or business@ybl">
              <input className="input h-11 font-mono" maxLength={120} placeholder="merchant@upi" value={upiId} onChange={e => setUpiId(e.target.value)} />
            </Field>
            <Field label="Payee / Business Name *" hint="Shown inside the user's UPI app">
              <input className="input h-11" maxLength={80} placeholder="SABSN Billing" value={upiName} onChange={e => setUpiName(e.target.value)} />
            </Field>
            <Field label="Payment Instructions / Support Contact · optional" className="sm:col-span-2"
              hint="Shown beneath the QR code (e.g. support phone or verification note)">
              <input className="input h-11" maxLength={240} placeholder="e.g. Pay and enter 12-digit UTR. Call +91 98765 43210 for urgent approval."
                value={payNote} onChange={e => setPayNote(e.target.value)} />
            </Field>
          </div>

          <FormError>{upiErr}</FormError>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={upiBusy} icon={<Save className="size-4" />}>
              Save UPI Details
            </Button>
          </div>
        </form>

        {/* Live QR Preview */}
        <aside className="card flex flex-col items-center justify-center p-6 text-center">
          <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-ink-3">Live User QR Preview</span>
          <div className="mt-2.5 inline-flex flex-wrap justify-center gap-1 rounded-full bg-panel p-1">
            {plans.map(p => (
              <button key={p.id} type="button" onClick={() => setPreviewPlanId(p.id)}
                className={cn(
                  'cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  previewPlan?.id === p.id ? 'bg-brand-800 text-white shadow-sm' : 'text-ink-3 hover:text-ink',
                )}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-3">
            {previewValid ? (
              <UpiQr uri={previewUri} size={172} />
            ) : (
              <div className="grid size-[172px] place-items-center rounded-2xl border-2 border-dashed border-line bg-panel px-4 text-[12.5px] text-ink-3">
                Enter a valid UPI ID to preview the scannable QR code
              </div>
            )}
          </div>
          <div className="mt-3 font-mono text-[13px] font-bold text-ink">{upiId.trim() || 'No UPI ID yet'}</div>
          <div className="text-[12px] text-ink-3">{upiName.trim() || 'SABSN Billing'} · <b className="tnum text-brand-800">{rs(samplePrice)}</b></div>
        </aside>
      </div>

      {/* Plans Editor */}
      <form onSubmit={savePlans} className="card space-y-4 p-5 md:p-7">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ok/10 text-ok"><Crown className="size-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[18px] font-bold text-ink">Subscription Packages</h2>
            <p className="text-[13px] text-ink-3">Set the prices (₹), duration in months, and availability for each tier.</p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p, idx) => {
            const perMonth = p.months > 0 ? Math.round(p.price / p.months) : p.price;
            return (
              <div key={p.id} className={cn(
                'rounded-2xl border p-4 space-y-3 transition-colors',
                p.active ? 'border-brand-700/25 bg-panel/70' : 'border-line-soft bg-soft/60 opacity-75',
              )}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-ink-3">{p.id}</span>
                    <Pill tone={p.active ? 'ok' : 'off'}>{p.active ? `${rs(perMonth)}/mo` : 'Disabled'}</Pill>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-ink">
                    <input type="checkbox" className="size-4 accent-brand-700" checked={p.active}
                      onChange={e => updatePlan(idx, { active: e.target.checked })} />
                    Enabled
                  </label>
                </div>
                <Field label="Display Label">
                  <input className="input" maxLength={40} value={p.label} onChange={e => updatePlan(idx, { label: e.target.value })} />
                </Field>
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="Price (₹)">
                    <input className="input tnum" type="number" min={1} max={1000000} value={p.price}
                      onChange={e => updatePlan(idx, { price: Math.max(1, parseInt(e.target.value || '0', 10) || 0) })} />
                  </Field>
                  <Field label="Months">
                    <input className="input tnum" type="number" min={1} max={36} value={p.months}
                      onChange={e => updatePlan(idx, { months: Math.max(1, parseInt(e.target.value || '1', 10) || 1) })} />
                  </Field>
                </div>
                {p.test && (
                  <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-warn">
                    <CheckCircle2 className="size-3.5" aria-hidden /> Local test price override active
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <FormError>{planErr}</FormError>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={planBusy} icon={<Save className="size-4" />}>
            Save Packages
          </Button>
        </div>
      </form>
    </div>
  );
}
