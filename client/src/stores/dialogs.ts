import type { ReactNode } from 'react';
import { create } from 'zustand';

/**
 * A small stack of open dialogs. Any code can open one (`openDialog(<BillView bill={b} />)`),
 * so flows like "save bill → show it → cancel it" don't need state threaded through components.
 */
interface DialogEntry { id: number; node: ReactNode }
interface DialogState {
  stack: DialogEntry[];
  open: (node: ReactNode) => number;
  close: (id?: number) => void;
  replace: (node: ReactNode) => number;
  closeAll: () => void;
}

let seq = 0;
export const useDialogs = create<DialogState>((set, get) => ({
  stack: [],
  open: node => { const id = ++seq; set(s => ({ stack: [...s.stack, { id, node }] })); return id; },
  close: id => set(s => ({ stack: id == null ? s.stack.slice(0, -1) : s.stack.filter(d => d.id !== id) })),
  replace: node => { get().close(); return get().open(node); },
  closeAll: () => set({ stack: [] }),
}));

export const openDialog = (node: ReactNode) => useDialogs.getState().open(node);
export const replaceDialog = (node: ReactNode) => useDialogs.getState().replace(node);
export const closeDialog = (id?: number) => useDialogs.getState().close(id);
export const closeAllDialogs = () => useDialogs.getState().closeAll();
