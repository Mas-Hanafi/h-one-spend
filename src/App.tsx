import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RealtimeProvider } from '@neon/realtime-react';
import { fetchMe, spendRealtimeClient } from './lib/apiClient';
import { useSpendStore } from './store/useSpendStore';
import { LoginGate } from './components/LoginGate';
import { AppShell } from './components/AppShell';
import { OverviewPage } from './pages/OverviewPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { FinanceApPage } from './pages/FinanceApPage';
import { VendorsPage } from './pages/VendorsPage';
import { AuditTracePage } from './pages/AuditTracePage';
import { VendorPortalPage } from './pages/VendorPortalPage';

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const authUser = useSpendStore((s) => s.authUser);
  const setAuthUser = useSpendStore((s) => s.setAuthUser);
  const refreshData = useSpendStore((s) => s.refreshData);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = await fetchMe();
        if (active) setAuthUser(user);
        if (active && user) {
          await refreshData();
        }
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [setAuthUser, refreshData]);

  useEffect(() => {
    if (authUser && !booting) {
      void refreshData();
    }
  }, [authUser?.id, booting, refreshData]);

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8FBFE] flex flex-col items-center justify-center gap-3">
        <div className="flex items-center gap-2.5 animate-pulse">
          <img src="/logo-hone.png" alt="H ONE" className="h-9 w-auto object-contain" />
          <span className="px-2.5 py-0.5 rounded-full bg-[#2D5A88] text-[#F8FBFE] font-extrabold text-xs tracking-widest uppercase">
            SPEND
          </span>
        </div>
        <div className="text-xs font-bold text-[#4A647D]">Menghubungkan ke HOne Spend Postgres...</div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginGate />;
  }

  const isVendor = authUser.workspace === 'vendor';

  const content = (
    <BrowserRouter>
      <AppShell>
        {isVendor ? (
          <Routes>
            <Route path="/vendor-portal" element={<VendorPortalPage />} />
            <Route path="*" element={<Navigate to="/vendor-portal" replace />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/procurement" element={<ProcurementPage />} />
            <Route path="/finance" element={<FinanceApPage />} />
            <Route path="/vendors" element={<VendorsPage />} />
            <Route path="/audit" element={<AuditTracePage />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        )}
      </AppShell>
    </BrowserRouter>
  );

  if (spendRealtimeClient) {
    return <RealtimeProvider client={spendRealtimeClient}>{content}</RealtimeProvider>;
  }
  return content;
};

export default App;
