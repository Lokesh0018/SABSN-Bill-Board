import { create } from 'zustand';
import type { PayMode } from '@/types/api';
import { newRef } from '@/lib/bill';

export interface CartLine { id: number; qty: number; rate: string }
export type CustomerField = 'name' | 'slNo' | 'phone' | 'gstin';

interface CartState {
  lines: CartLine[];
  name: string; slNo: string; phone: string; gstin: string;
  hint: string;
  mode: PayMode;
  /** safe retry: the server never saves the same ref twice; a changed bill gets a new ref */
  ref: string; refSig: string;
  toggle: (id: number) => void;
  addOne: (id: number) => number;
  step: (id: number, d: number) => void;
  remove: (id: number) => void;
  setRate: (id: number, rate: string) => void;
  setField: (k: CustomerField, v: string) => void;
  setHint: (h: string) => void;
  setMode: (m: PayMode) => void;
  keepOnly: (ids: Set<number>) => void;
  /** a new ref when the bill changed after a failed save */
  refFor: (sig: string) => string;
  clear: () => void;
}

const MAX = 9999;
export const DEFAULT_HINT = 'Type the name: old customers show below it.';

/** The bill being made. Kept in memory while moving between screens. */
export const useCart = create<CartState>((set, get) => ({
  lines: [], name: '', slNo: '', phone: '', gstin: '', hint: DEFAULT_HINT, mode: 'UPI', ref: newRef(), refSig: '',
  toggle: id => set(s => ({ lines: s.lines.some(l => l.id === id) ? s.lines.filter(l => l.id !== id) : [...s.lines, { id, qty: 1, rate: '' }] })),
  addOne: id => {
    const cur = get().lines.find(l => l.id === id);
    const qty = cur ? Math.min(MAX, cur.qty + 1) : 1;
    set(s => ({ lines: cur ? s.lines.map(l => (l.id === id ? { ...l, qty } : l)) : [...s.lines, { id, qty: 1, rate: '' }] }));
    return qty;
  },
  step: (id, d) => set(s => ({
    lines: s.lines.flatMap(l => (l.id !== id ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: Math.min(MAX, l.qty + d) }])),
  })),
  remove: id => set(s => ({ lines: s.lines.filter(l => l.id !== id) })),
  setRate: (id, rate) => set(s => ({ lines: s.lines.map(l => (l.id === id ? { ...l, rate } : l)) })),
  setField: (k, v) => set({ [k]: v } as Partial<CartState>),
  setHint: hint => set({ hint }),
  setMode: mode => set({ mode }),
  keepOnly: ids => set(s => (s.lines.every(l => ids.has(l.id)) ? s : { lines: s.lines.filter(l => ids.has(l.id)) })),
  refFor: sig => {
    const s = get();
    const ref = s.refSig && s.refSig !== sig ? newRef() : s.ref;
    set({ ref, refSig: sig });
    return ref;
  },
  clear: () => set({ lines: [], name: '', slNo: '', phone: '', gstin: '', hint: DEFAULT_HINT, ref: newRef(), refSig: '' }),
}));
