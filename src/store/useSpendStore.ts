import { create } from 'zustand';
import { clearStoredSession, fetchBootstrap, loadStoredSession } from '../lib/apiClient';
import { readSpendLocale, saveSpendLocale, type SpendLocale } from '../lib/i18n';
import type { BootstrapSnapshot, SpendAuthUser } from '../types/spend';

interface SpendStore {
  authUser: SpendAuthUser | null;
  snapshot: BootstrapSnapshot | null;
  locale: SpendLocale;
  loading: boolean;
  error: string | null;
  toast: string | null;

  setAuthUser: (user: SpendAuthUser | null) => void;
  setLocale: (locale: SpendLocale) => void;
  refreshData: () => Promise<void>;
  showToast: (msg: string) => void;
  clearToast: () => void;
  logout: () => void;
}

const initialSession = typeof window !== 'undefined' ? loadStoredSession() : null;
const initialLocale: SpendLocale = typeof window !== 'undefined' ? readSpendLocale() : 'en-US';

export const useSpendStore = create<SpendStore>((set) => ({
  authUser: initialSession?.user ?? null,
  snapshot: null,
  locale: initialLocale,
  loading: false,
  error: null,
  toast: null,

  setAuthUser: (user) => set({ authUser: user }),

  setLocale: (locale) => {
    saveSpendLocale(locale);
    set({ locale });
  },

  refreshData: async () => {
    set({ loading: true, error: null });
    try {
      const data = await fetchBootstrap();
      set({ snapshot: data, loading: false });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Gagal memuat data HOne Spend.',
      });
    }
  },

  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      set((s) => (s.toast === msg ? { toast: null } : s));
    }, 3400);
  },

  clearToast: () => set({ toast: null }),

  logout: () => {
    clearStoredSession();
    set({ authUser: null, snapshot: null, error: null });
  },
}));
