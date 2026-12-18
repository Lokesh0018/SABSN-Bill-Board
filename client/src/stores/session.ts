import { create } from 'zustand';
import { api, setCsrf } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { closeAllDialogs } from '@/stores/dialogs';
import type { AuthPayload, Settings, User } from '@/types/api';

/** Which screen the app is on. Everything before "app" is a full-screen gate; "setup" only on a fresh install. */
export type Phase = 'loading' | 'error' | 'setup' | 'login' | 'app';

interface SessionState {
  phase: Phase;
  /** message shown on the gate screen (error, "please log in again" …) */
  notice: string;
  user: User | null;
  settings: Settings;

  boot: () => Promise<void>;
  /** after auth/login or auth/setup */
  apply: (d: AuthPayload) => void;
  enterApp: () => void;
  showLogin: (msg?: string) => void;
  showSetup: () => void;
  logout: () => Promise<void>;
  setSettings: (s: Partial<Settings>) => void;
  refreshMe: () => Promise<void>;
}

const EMPTY_SETTINGS = {} as Settings;

export const useSession = create<SessionState>((set, get) => ({
  phase: 'loading',
  notice: '',
  user: null,
  settings: EMPTY_SETTINGS,

  async boot() {
    set({ phase: 'loading', notice: '' });
    try {
      const d = await api<AuthPayload>('auth/me');
      setCsrf(d.csrf);
      set({ settings: d.settings || EMPTY_SETTINGS });
      if (d.setup) return get().showSetup();
      if (d.user) { set({ user: d.user }); return get().enterApp(); }
      get().showLogin();
    } catch (e) {
      set({ phase: 'error', notice: (e as Error).message });
    }
  },

  apply(d) {
    setCsrf(d.csrf);
    set(s => ({
      user: d.user ?? s.user,
      settings: d.settings ?? s.settings,
    }));
  },

  enterApp() {
    if (!get().user) return get().showLogin();
    set({ phase: 'app', notice: '' });
  },

  showLogin: (msg = '') => set({ phase: 'login', notice: msg, user: null }),
  showSetup: () => set({ phase: 'setup', notice: '' }),

  async logout() {
    try { const d = await api<{ csrf: string }>('auth/logout', { method: 'POST' }); setCsrf(d.csrf); } catch { /* ignore */ }
    // a shared shop device: the next person must not see this login's bills, dues or products from the cache
    queryClient.clear();
    closeAllDialogs();
    get().showLogin();
  },

  setSettings: s => set(st => ({ settings: { ...st.settings, ...s } })),

  async refreshMe() {
    try {
      const d = await api<AuthPayload>('auth/me');
      setCsrf(d.csrf);
      if (d.user === null) return get().showLogin('Your session has ended.');
      set(s => ({ user: d.user ?? s.user, settings: d.settings ?? s.settings }));
    } catch { /* keep the last known values */ }
  },
}));

/* ---------- selectors ---------- */
export const useIsOwner = () => useSession(s => s.user?.role === 'owner');
export const useSettings = () => useSession(s => s.settings);
