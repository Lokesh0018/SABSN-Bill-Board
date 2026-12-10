import type { Bill, PayMode } from '@/types/api';
import { dateForFile, fileSafe } from './format';

/** The shop's Sl. No. is the bill number (old bills: their old number) */
export const billNo = (b: Pick<Bill, 'sl_no' | 'bill_no'> | null | undefined) =>
  (b && b.sl_no) || String(b && b.bill_no != null ? b.bill_no : '');

export const billFileName = (b: Bill) =>
  `Bill-${fileSafe(billNo(b))}-${fileSafe(b.customer?.name)}-${dateForFile(b.date)}`;

export const payLabel = (m: PayMode | string) => (m === 'Later' ? 'Pay later' : m);

export const isCustomBill = (b: Pick<Bill, 'kind'>) => b.kind === 'custom';

/** Custom bill on Pay later: prints Advance paid + BALANCE DUE instead of "Paid by" */
export const hasBalance = (b: Pick<Bill, 'kind' | 'paid_by'>) => isCustomBill(b) && b.paid_by === 'Later';

export const billPaidBy = (b: Bill) =>
  hasBalance(b) ? ((b.advance || 0) > 0 ? `Advance · ${b.advance_by}` : 'Pay later') : payLabel(b.paid_by);

/** 32 random hex chars: makes saving a bill safe to retry (the server never saves the same ref twice) */
export const newRef = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

/** "Phone app · RMX3771 · Android 15" → "RMX3771" */
export const shortDevice = (n: string) =>
  String(n).replace(/^Phone app\s*·\s*/, '').replace(/\s*·\s*Android.*$/, '').replace(/^Device\s*·\s*/, '');
