import { create } from 'zustand';
import { clearStoredSession, fetchBootstrap, loadStoredSession } from '../lib/apiClient';
import type { BootstrapSnapshot, SpendAuthUser } from '../types/spend';

interface SpendStore {
  authUser: SpendAuthUser | null;
  snapshot: BootstrapSnapshot | null;
  loading: boolean;
  error: string | null;
  toast: string | null;

  setAuthUser: (user: SpendAuthUser | null) => void;
  refreshData: () => Promise<void>;
  showToast: (msg: string) => void;
  clearToast: () => void;
  logout: () => void;
}

const initialSession = typeof window !== 'undefined' ? loadStoredSession() : null;

export const useSpendStore = create<SpendStore>((set) => ({
  authUser: initialSession?.user ?? null,
  snapshot: null,
  loading: false,
  error: null,
  toast: null,

  setAuthUser: (user) => set({ authUser: user }),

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
