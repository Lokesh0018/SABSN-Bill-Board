// TEMPORARY test page (delete after checking): builds the PDF in memory, nothing is saved
import '@/styles/index.css';
import { makeBillPdf } from '@/features/print/pdf';
import type { Bill, Settings } from '@/types/api';
const mk = (n: number) => ({ id: 5, bill_no: 1, sl_no: 'SABSN_001', date: '2026-12-10', time: '10:00', customer: { name: 'Hari Prasad', phone: '9848012345', gstin: '' },
  total: n * 100, items_count: n, paid_by: 'Cash', kind: 'custom', advance: 0, advance_by: '', balance: 0, status: 'ok',
  items: Array.from({ length: n }, (_, i) => ({ name: `Product ${i + 1}`, details: '', qty: 1, rate: 100, amount: 100 })) }) as unknown as Bill;
const settings = { shop_name: 'Sri Ayyappa Bala Sai Nursery', address: 'Madhurawada', gstin: '', terms: 'Goods once sold will not be taken back.', jurisdiction: 'Visakhapatnam', phone1: '98499 36169' } as unknown as Settings;
(window as unknown as Record<string, unknown>).runPdf = async (n: number, view: 'a4' | 'rc') => {
  const t = performance.now();
  const { blob, name } = await makeBillPdf(mk(n), settings, view);
  const txt = await blob.text();
  return { name, kb: Math.round(blob.size / 1024), pages: (txt.match(/\/Type \/Page[^s]/g) || []).length, ms: Math.round(performance.now() - t) };
};
