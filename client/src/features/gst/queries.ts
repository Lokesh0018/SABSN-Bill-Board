import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import type { Bill, GstNumber, Settings } from '@/types/api';

/** The shop's saved GST numbers (GST page; New Bill's GST box) */
export function useGstins() {
  return useQuery({ queryKey: ['gstins'], queryFn: () => apiGet<{ gstins: GstNumber[] }>('gstins').then(d => d.gstins), staleTime: 60_000 });
}

/** The GSTIN printed on a bill: the one picked on it; older bills (none saved) show the Settings GSTIN */
export const billGstin = (b: Pick<Bill, 'gstin'>, s: Pick<Settings, 'gstin'>) =>
  b.gstin === null || b.gstin === undefined ? String(s.gstin || '') : b.gstin;

/** Settings as seen by one bill's print: its own GSTIN (so BILL / BILL OF SUPPLY / TAX INVOICE and the header follow it) */
export const settingsForBill = <S extends Pick<Settings, 'gstin'>>(b: Pick<Bill, 'gstin'>, s: S): S => ({ ...s, gstin: billGstin(b, s) });
