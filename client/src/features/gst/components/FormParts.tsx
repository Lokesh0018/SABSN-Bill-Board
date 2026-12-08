import type { ReactNode } from 'react';
import { Pill } from '@/components/ui';
import { STATUS, type ReturnStatus } from '../types';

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

