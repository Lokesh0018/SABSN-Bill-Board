import type { ReactNode } from 'react';
import { CheckCircle2, MapPin, Undo2 } from 'lucide-react';
import { Button, Pill } from '@/components/ui';
import { dmy, paise2 } from '@/lib/format';
import { STATUS, type Filing, type ReturnStatus } from '../types';

/** Header block of a GST form (maroon band + key facts), also used when printing. */
export function FormHead({ title, sub, rows }: { title: string; sub: string; rows: [string, ReactNode][] }) {
  return (
    <div className="gfh">
      <div><small>FORM GST {title}</small><b>{sub}</b></div>
      <div className="gfm">{rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
    </div>
  );
}

export function StatusPill({ status, year }: { status: ReturnStatus; year?: boolean }) {
  const [label, tone] = STATUS[status];
  return <Pill tone={tone}>{year && status === 'open' ? 'Year running' : label}</Pill>;
}

export const statusText = (status: ReturnStatus, year?: boolean) => (year && status === 'open' ? 'Year running' : STATUS[status][0]);

export const PERIODS = [{ value: 0, label: 'Full year' }, { value: 1, label: 'Q1 · Apr–Jun' }, { value: 2, label: 'Q2 · Jul–Sep' }, { value: 3, label: 'Q3 · Oct–Dec' }, { value: 4, label: 'Q4 · Jan–Mar' }];


/* ---------------- on-screen only (never printed) ---------------- */

/** "Total to pay" panel under a return: big amount, breakdown, and filed state or "Mark as filed". */
export function PayPanel({ label, amount, detail, filing, onFile, onUndo }: {
  label: ReactNode; amount: ReactNode; detail: ReactNode; filing?: Filing | null; onFile: () => void; onUndo: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-brand-700/20 bg-brand-700/[.04] p-4 md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
        <b className="tnum block text-[26px] font-extrabold leading-tight text-brand-800">{amount}</b>
        <p className="mt-0.5 text-[12.5px] text-ink-2">{detail}</p>
      </div>
      {filing ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2 rounded-xl bg-ok-soft px-3.5 py-2.5 text-[12.5px] font-semibold text-ok">
            <CheckCircle2 className="mt-px size-4 shrink-0" aria-hidden />
            <span>Filed on {dmy(filing.filed_on)}{filing.arn && <><br /><span className="font-mono">ARN {filing.arn}</span></>}{filing.amount_paid ? <><br />Paid {paise2(filing.amount_paid)}</> : null}</span>
          </div>
          <Button variant="ghost" className="h-11 md:h-9" icon={<Undo2 className="size-4" />} onClick={onUndo}>Undo filed</Button>
        </div>
      ) : (
        <Button variant="primary" size="lg" className="md:h-10 md:text-[13.5px]" icon={<CheckCircle2 className="size-4" />} onClick={onFile}>Mark as filed</Button>
      )}
    </div>
  );
}

/** Numbered "where to enter this" steps */
export function Steps({ title, steps, foot }: { title: ReactNode; steps: ReactNode[]; foot?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-soft p-4">
      <b className="flex items-center gap-2 text-[13.5px]"><MapPin className="size-4 text-brand-700" aria-hidden />{title}</b>
      <ol className="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-700 text-[11.5px] font-bold text-white" aria-hidden>{i + 1}</span>
            <span className="min-w-0 pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {foot && <p className="mt-3 text-[12px] text-ink-3">{foot}</p>}
    </div>
  );
}
