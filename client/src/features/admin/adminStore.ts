import { create } from 'zustand';
import { api, setCsrf } from '@/api/client';

export type AdminPhase = 'loading' | 'error' | 'setup' | 'login' | 'app';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: 'admin';
}

interface AdminMePayload {
  admin: AdminUser | null;
  setup: boolean;
  csrf: string;
}

interface AdminSessionState {
  phase: AdminPhase;
  notice: string;
  admin: AdminUser | null;
  boot: () => Promise<void>;
  apply: (d: { admin: AdminUser; csrf: string }) => void;
  showLogin: (msg?: string) => void;
  logout: () => Promise<void>;
}

export const useAdminSession = create<AdminSessionState>((set, get) => ({
  phase: 'loading',
  notice: '',
  admin: null,

  async boot() {
    set({ phase: 'loading', notice: '' });
    try {
      const d = await api<AdminMePayload>('admin/me');
      setCsrf(d.csrf);
      if (d.setup) return set({ phase: 'setup', admin: null, notice: '' });
      if (d.admin) return set({ phase: 'app', admin: d.admin, notice: '' });
      set({ phase: 'login', admin: null, notice: '' });
    } catch (e) {
      set({ phase: 'error', notice: (e as Error).message });
    }
  },

  apply(d) {
    setCsrf(d.csrf);
    set({ admin: d.admin, phase: 'app', notice: '' });
  },

  showLogin: (msg = '') => set({ phase: 'login', notice: msg, admin: null }),

  async logout() {
    try {
      const d = await api<{ csrf: string }>('admin/logout', { method: 'POST' });
      setCsrf(d.csrf);
    } catch { /* ignore */ }
    get().showLogin();
  },
}));
