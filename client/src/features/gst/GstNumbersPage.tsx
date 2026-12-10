import { useState } from 'react';
import { BadgeCheck, FileText, Pencil, Percent, Plus, Receipt, Trash2 } from 'lucide-react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, ErrorState, Field, FormError, Modal, Notice, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { plural } from '@/lib/format';
import { cn } from '@/lib/cn';
import { errorText, toast } from '@/lib/notify';
import type { GstNumber } from '@/types/api';
import { useGstins } from './queries';

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const refresh = () => queryClient.invalidateQueries({ queryKey: ['gstins'] });

/** GST state codes (first two digits of a GSTIN) */
const STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha',
  '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other territory',
};
const stateOf = (g: string) => STATES[g.slice(0, 2)] || '';

/** GST page: the shop's GST numbers as cards. Add, change or remove them; New Bill offers them in its GST box. */
export function GstNumbersPage() {
  const q = useGstins();
  const list = q.data || [];
  const add = () => openDialog(<GstinDialog item={null} />);
  const bills = list.reduce((t, g) => t + g.bills, 0);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7">
      {/* header (dashboard style) */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[38px]">GST numbers</h1>
          <p className="mt-1 max-w-[640px] text-[14px] text-ink-3">Save your GST numbers with their GST %. On New Bill you pick one, or No GST.</p>
        </div>
        <button type="button" onClick={add}
          className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] px-6 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110">
          <Plus className="size-4" aria-hidden /> Add GST number
        </button>
      </div>

      {q.isPending ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="h-[200px] animate-pulse rounded-[24px] bg-white motion-reduce:animate-none" />)}</div>
      ) : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <>
          {/* summary */}
          <div className="grid gap-5 sm:grid-cols-3">
            <Tile hero label="Saved GST numbers" value={String(list.length)} foot={list.length ? 'Offered in the GST box on New Bill' : 'Add one to print it on bills'} />
            <Tile label="New Bill picks first" value={list[0] ? list[0].gstin : '—'} mono foot={list[0] ? `${list[0].rate > 0 ? `GST ${list[0].rate}%` : 'No GST % added'}${list[0].name ? ` · ${list[0].name}` : ''}` : 'Nothing saved yet'} />
            <Tile label="Bills with a GST number" value={String(bills)} foot={bills ? 'Each keeps the number printed on it' : 'No bills use one yet'} />
          </div>

          {/* the numbers */}
          <section aria-label="Your GST numbers" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((g, i) => <GstCard key={g.id} g={g} first={i === 0} />)}
            <button type="button" onClick={add}
              className="group flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-3 rounded-[24px] border-2 border-dashed border-[#C9D3CC] bg-white/50 p-6 text-center transition-colors duration-150 hover:border-brand-700/60 hover:bg-white">
              <span className="grid size-12 place-items-center rounded-full bg-brand-700/10 text-brand-700 transition-colors duration-150 group-hover:bg-brand-700 group-hover:text-white"><Plus className="size-5" aria-hidden /></span>
              <b className="text-[15px] text-ink">{list.length ? 'Add another GST number' : 'Add your first GST number'}</b>
              <span className="max-w-[240px] text-[12.5px] text-ink-3">15 letters and numbers, with the GST % to add on bills.</span>
            </button>
          </section>

          {/* how it works */}
          <section aria-label="How GST numbers work" className="grid gap-4 rounded-[24px] bg-white p-5 shadow-[0_1px_2px_rgba(16,40,28,.04)] md:grid-cols-3 md:p-6">
            {[
              [BadgeCheck, 'Save a number', 'Add each GSTIN you bill under, with its GST %.'],
              [Percent, 'Pick it on New Bill', 'Its GST % is added after the amount. 0 % only prints the number.'],
              [FileText, 'Printed on the bill', 'Old bills keep their number and GST, even if you change or delete it here.'],
            ].map(([Icon, t, d], i) => {
              const I = Icon as typeof BadgeCheck;
              return (
                <div key={i} className="flex items-start gap-3">
                  <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-soft text-brand-700" aria-hidden>
                    <I className="size-5" /><b className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-brand-800 text-[10.5px] text-white">{i + 1}</b>
                  </span>
                  <div className="min-w-0"><b className="block text-[14px] text-ink">{t as string}</b><p className="mt-0.5 text-[12.5px] text-ink-3">{d as string}</p></div>
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}

/** Summary tile (dashboard KPI look); `hero` = dark green */
function Tile({ label, value, foot, hero, mono }: { label: string; value: string; foot: string; hero?: boolean; mono?: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-[24px] p-5 md:p-6', hero ? 'bg-[radial-gradient(120%_90%_at_100%_0%,#1F7A4D_0%,#0B3F2B_60%,#06281B_100%)] text-white shadow-[0_14px_30px_rgba(11,63,43,.25)]' : 'bg-white shadow-[0_1px_2px_rgba(16,40,28,.04)]')}>
      <span className={cn('text-[14px] font-semibold', hero ? 'text-white/85' : 'text-ink')}>{label}</span>
      <b className={cn('mt-3 truncate font-bold leading-tight tracking-tight', mono ? 'font-mono text-[22px] tracking-wide' : 'tnum text-[34px]', hero ? 'text-white' : 'text-ink')}>{value}</b>
      <span className={cn('mt-1.5 truncate text-[12px]', hero ? 'text-white/70' : 'text-ink-3')}>{foot}</span>
    </div>
  );
}

/** One GST number as a card: number, name, state, GST %, bills, edit / delete */
function GstCard({ g, first }: { g: GstNumber; first: boolean }) {
  const state = stateOf(g.gstin);
  return (
    <article className="group relative flex min-h-[220px] flex-col rounded-[24px] bg-white p-5 shadow-[0_1px_2px_rgba(16,40,28,.04)] transition-shadow duration-200 hover:shadow-[0_14px_34px_rgba(16,40,28,.10)] md:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-700/10 text-brand-700" aria-hidden><BadgeCheck className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[15px] text-ink">{g.name || 'No name'}</b>
          <span className="block truncate text-[12px] text-ink-3">{state ? `${state} · state ${g.gstin.slice(0, 2)}` : `State ${g.gstin.slice(0, 2)}`}</span>
        </div>
        {first && <span className="shrink-0 rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[11px] font-semibold text-brand-800">Picked first</span>}
      </div>

      <div className="mt-5 rounded-2xl bg-soft px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[.12em] text-ink-3">GSTIN</span>
        <b className="mt-0.5 block truncate font-mono text-[19px] tracking-[.08em] text-ink">{g.gstin}</b>
      </div>

      <div className="mt-auto flex items-center gap-2 pt-5">
        <RatePill rate={g.rate} big />
        <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3"><Receipt className="size-3.5" aria-hidden />{plural(g.bills, 'bill')}</span>
        <span className="flex-1" />
        <button type="button" onClick={() => openDialog(<GstinDialog item={g} />)} aria-label={`Edit ${g.gstin}`} title="Edit"
          className="grid size-11 cursor-pointer place-items-center rounded-full border border-line text-ink-2 transition-colors duration-150 hover:border-brand-700/50 hover:bg-brand-50 hover:text-brand-800 md:size-10">
          <Pencil className="size-4" />
        </button>
        <button type="button" onClick={() => openDialog(<DeleteGstinDialog item={g} />)} aria-label={`Delete ${g.gstin}`} title="Delete"
          className="grid size-11 cursor-pointer place-items-center rounded-full border border-line text-ink-3 transition-colors duration-150 hover:border-danger/40 hover:bg-danger-soft hover:text-danger md:size-10">
          <Trash2 className="size-4" />
        </button>
      </div>
    </article>
  );
}

const RATES = [0, 5, 12, 18, 28];

const RatePill = ({ rate, big }: { rate: number; big?: boolean }) => (
  <span className={cn('tnum inline-flex items-center rounded-full font-semibold', big ? 'h-9 px-3.5 text-[13.5px]' : 'px-2 py-0.5 text-[12px]',
    rate > 0 ? (big ? 'bg-brand-800 text-white' : 'bg-brand-700/10 text-brand-800') : 'bg-line-soft text-ink-3')}>
    {rate > 0 ? `GST ${rate}%` : 'No GST %'}
  </span>
);

/** Add or edit one GST number */
function GstinDialog({ item }: { item: GstNumber | null }) {
  const [gstin, setGstin] = useState(item?.gstin || '');
  const [name, setName] = useState(item?.name || '');
  const [rate, setRate] = useState(item ? String(item.rate) : '18');
  const rateNum = Number(rate);
  const rateOk = rate.trim() !== '' && /^\d{1,3}(\.\d{1,2})?$/.test(rate.trim()) && rateNum <= 100;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const clean = gstin.trim().toUpperCase();
  const ok = GSTIN_RE.test(clean);
  const save = async () => {
    if (!ok) return setErr('The GST number has 15 letters and numbers, e.g. 37ABCDE1234F1Z5.');
    if (!rateOk) return setErr('Type the GST % (0 to 100), e.g. 5, 12 or 18.');
    setBusy(true); setErr('');
    try {
      await apiPost('gstins/save', { id: item?.id ?? null, gstin: clean, name: name.trim(), rate: rate.trim() });
      refresh();
      closeDialog();
      toast.success(item ? 'GST number updated' : 'GST number added');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title={item ? 'Edit GST number' : 'Add GST number'} size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Cancel</Button><Spacer /><Button variant="primary" loading={busy} onClick={save}>{item ? 'Save changes' : 'Add'}</Button></>}>
      <Field label="GST number (GSTIN)" hint={clean.length ? `${clean.length}/15${clean.length === 15 && !ok ? ' · check the letters and numbers' : ''}` : '15 letters and numbers, e.g. 37ABCDE1234F1Z5'}>
        <input className="input font-mono uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal" data-autofocus maxLength={15}
          autoComplete="off" spellCheck={false} placeholder="37ABCDE1234F1Z5" value={gstin}
          onChange={e => setGstin(e.target.value.toUpperCase().replace(/\s/g, ''))} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
      </Field>
      <Field label="Name · optional" hint="Helps you pick the right one on New Bill, e.g. the business or branch name.">
        <input className="input" maxLength={80} placeholder="e.g. Sri Ayyappa Bala Sai Nursery" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
      </Field>
      <Field label="GST %" hint={rateOk && rateNum === 0 ? 'At 0 % the number is printed on the bill but no GST is added.' : 'Added to bills made with this GST number.'}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative w-28">
            <input className="input pr-8 tnum" inputMode="decimal" maxLength={6} placeholder="18" value={rate} aria-label="GST percent"
              onChange={e => setRate(e.target.value.replace(/[^\d.]/g, ''))} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-ink-3">%</span>
          </span>
          <div role="radiogroup" aria-label="Common GST rates" className="flex flex-wrap gap-1.5">
            {RATES.map(r => (
              <button key={r} type="button" role="radio" aria-checked={rateOk && rateNum === r} onClick={() => setRate(String(r))}
                className={cn('h-10 min-w-11 cursor-pointer rounded-full border px-3 text-[13px] font-semibold transition-colors duration-150 md:h-9',
                  rateOk && rateNum === r ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-ink-2 hover:border-brand-700/50 hover:text-ink')}>
                {r}%
              </button>
            ))}
          </div>
        </div>
      </Field>
      {item && item.bills > 0 && <Notice tone="info">{plural(item.bills, 'bill')} already made with {item.gstin} keep their number and GST as they are.</Notice>}
      <FormError>{err}</FormError>
    </Modal>
  );
}

function DeleteGstinDialog({ item }: { item: GstNumber }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try {
      await apiPost('gstins/delete', { id: item.id });
      refresh();
      closeDialog();
      toast(`${item.gstin} removed`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Delete this GST number?" size="sm" onClose={() => closeDialog()}
      footer={<><Button onClick={() => closeDialog()}>Keep it</Button><Spacer /><Button variant="danger" loading={busy} onClick={go}>Delete</Button></>}>
      <div className="rounded-xl border border-line bg-soft px-3.5 py-2.5">
        <b className="block font-mono text-[15px] tracking-wide">{item.gstin}</b>
        {item.name && <span className="text-[12.5px] text-ink-3">{item.name}</span>}
      </div>
      <p className="text-[13px] text-ink-2">
        It will no longer be offered on New Bill. {item.bills > 0 ? `The ${plural(item.bills, 'bill')} already made with it keep it printed.` : 'No bills use it yet.'}
      </p>
      <FormError>{err}</FormError>
    </Modal>
  );
}
