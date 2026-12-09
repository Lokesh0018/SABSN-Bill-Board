import { create } from 'zustand';
import { api, setCsrf } from '@/api/client';
import type { AuthPayload, License, Settings, User } from '@/types/api';

/** Which screen the app is on. Everything before "app" is a full-screen gate; "login" is the first one on a new device. */
export type Phase = 'loading' | 'error' | 'license' | 'blocked' | 'setup' | 'login' | 'pickPlan' | 'app';

interface SessionState {
  phase: Phase;
  /** message shown on the gate screen (error, "please log in again" …) */
  notice: string;
  user: User | null;
  settings: Settings;
  license: License | null;
  loginReset: boolean;

  boot: () => Promise<void>;
  /** after license/activate, auth/login or auth/setup */
  apply: (d: AuthPayload) => void;
  enterApp: () => void;
  showLicense: (msg?: string) => void;
  showBlocked: (msg?: string) => void;
  showLogin: (msg?: string) => void;
  showSetup: () => void;
  showPickPlan: () => void;
  logout: () => Promise<void>;
  setSettings: (s: Partial<Settings>) => void;
  setLicense: (l: License) => void;
  refreshMe: () => Promise<void>;
}

const EMPTY_SETTINGS = {} as Settings;

export const useSession = create<SessionState>((set, get) => ({
  phase: 'loading',
  notice: '',
  user: null,
  settings: EMPTY_SETTINGS,
  license: null,
  loginReset: false,

  async boot() {
    set({ phase: 'loading', notice: '' });
    try {
      const d = await api<AuthPayload>('auth/me');
      setCsrf(d.csrf);
      set({ settings: d.settings || EMPTY_SETTINGS });
      if (d.license === false || !d.license) return get().showLogin();   // this device has no shop yet: email login finds it
      set({ license: d.license, loginReset: !!d.login_reset });
      if (d.license.state === 'blocked') return get().showBlocked();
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
      license: d.license ? d.license : s.license,
      loginReset: d.login_reset ?? s.loginReset,
    }));
  },

  enterApp() {
    const { license, user } = get();
    if (!user) return get().showLogin();
    if (license?.state === 'new') return get().showPickPlan();   // made by the admin: pick a plan and pay first
    set({ phase: 'app', notice: '' });
  },

  showLicense: (msg = '') => set({ phase: 'license', notice: msg, user: null }),
  showBlocked: (msg = '') => set({ phase: 'blocked', notice: msg, user: null }),
  showLogin: (msg = '') => set({ phase: 'login', notice: msg, user: null }),
  showSetup: () => set({ phase: 'setup', notice: '' }),
  showPickPlan: () => set({ phase: 'pickPlan', notice: '' }),

  async logout() {
    try { const d = await api<{ csrf: string }>('auth/logout', { method: 'POST' }); setCsrf(d.csrf); } catch { /* ignore */ }
    get().showLogin();
  },

  setSettings: s => set(st => ({ settings: { ...st.settings, ...s } })),
  setLicense: l => set({ license: l }),

  async refreshMe() {
    try {
      const d = await api<AuthPayload>('auth/me');
      setCsrf(d.csrf);
      set(s => ({ settings: d.settings ?? s.settings, license: d.license ? d.license : s.license }));
    } catch { /* keep the last known values */ }
  },
}));

/* ---------- selectors ---------- */
export const useIsOwner = () => useSession(s => s.user?.role === 'owner');
export const useSettings = () => useSession(s => s.settings);
export const useLicense = () => useSession(s => s.license);
export const hasFeature = (license: License | null, f: string) => !!license?.features?.includes(f);
export const useFeature = (f: string) => useSession(s => hasFeature(s.license, f));
