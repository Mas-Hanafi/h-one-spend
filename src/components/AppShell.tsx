import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Landmark,
  Building2,
  ShieldCheck,
  Truck,
  Menu,
  X,
  RefreshCw,
  LogOut,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import { useSpendStore } from '../store/useSpendStore';
import { tSpend } from '../lib/i18n';
import type { SpendRole } from '../lib/spendDomain';

const ROLE_LABELS: Record<SpendRole, string> = {
  requester: 'Requester',
  approver: 'GM / Approver',
  purchasing: 'Purchasing',
  finance: 'Finance AP',
  auditor: 'Auditor (Read-Only)',
  vendor: 'Vendor Portal',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const authUser = useSpendStore((s) => s.authUser);
  const snapshot = useSpendStore((s) => s.snapshot);
  const locale = useSpendStore((s) => s.locale);
  const setLocale = useSpendStore((s) => s.setLocale);
  const loading = useSpendStore((s) => s.loading);
  const toast = useSpendStore((s) => s.toast);
  const clearToast = useSpendStore((s) => s.clearToast);
  const refreshData = useSpendStore((s) => s.refreshData);
  const logout = useSpendStore((s) => s.logout);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (mq.matches) setMobileOpen(false);
    };
    mq.addEventListener('change', onResize);
    return () => mq.removeEventListener('change', onResize);
  }, []);

  const isVendor = authUser?.workspace === 'vendor';
  const pendingPrCount =
    snapshot?.purchaseRequests.filter((pr) => pr.status === 'pending_approval').length ?? 0;
  const pendingInvCount =
    snapshot?.invoices.filter((inv) => inv.status === 'submitted' || inv.status === 'exception').length ?? 0;

  const navItems = isVendor
    ? [{ to: '/vendor-portal', label: tSpend(locale, 'nav.vendorPortal'), icon: Truck, badge: snapshot?.rfqs.filter((r) => r.status === 'published').length ?? 0 }]
    : [
        { to: '/overview', label: tSpend(locale, 'nav.overview'), icon: LayoutDashboard, badge: 0 },
        { to: '/procurement', label: tSpend(locale, 'nav.procurement'), icon: ShoppingCart, badge: pendingPrCount },
        { to: '/finance', label: tSpend(locale, 'nav.finance'), icon: Landmark, badge: pendingInvCount },
        { to: '/vendors', label: tSpend(locale, 'nav.vendors'), icon: Building2, badge: 0 },
        { to: '/audit', label: tSpend(locale, 'nav.audit'), icon: ShieldCheck, badge: 0 },
      ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row text-[#1B263B]">
      {/* Desktop Material You Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-72 lg:fixed lg:inset-y-0 bg-[#E8F1F8]/80 backdrop-blur-md border-r border-[#B8D4E3]/70 z-30">
        <div className="px-5 py-4 border-b border-[#B8D4E3]/60 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <img src="/logo-hone.png" alt="H ONE" className="h-7 w-auto object-contain select-none" />
              <span className="px-2.5 py-0.5 rounded-full bg-[#2D5A88] text-[#F8FBFE] font-extrabold text-[10px] tracking-widest uppercase">
                SPEND
              </span>
            </div>
            <div className="inline-flex p-0.5 rounded-full bg-white border border-[#B8D4E3]/70">
              <button
                type="button"
                onClick={() => setLocale('en-US')}
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold cursor-pointer ${
                  locale === 'en-US' ? 'bg-[#2D5A88] text-white' : 'text-[#1B263B]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLocale('id-ID')}
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold cursor-pointer ${
                  locale === 'id-ID' ? 'bg-[#2D5A88] text-white' : 'text-[#1B263B]'
                }`}
              >
                ID
              </button>
            </div>
          </div>
          <div className="text-[10px] font-bold tracking-wide text-[#4A647D] uppercase">
            {isVendor ? 'External Vendor Workspace' : 'Hospitality P2P & Finance OS'}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between px-4 py-2.5 rounded-full text-sm font-bold transition-all ${
                    isActive
                      ? 'bg-[#2D5A88] text-[#F8FBFE] shadow-sm'
                      : 'text-[#1B263B]/85 hover:bg-white/80 hover:text-[#1B263B]'
                  }`
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge > 0 && (
                  <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#1B263B] text-[#B8D4E3] tabular-nums">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* H One Suite Cross-Links + Session Card */}
        <div className="p-3.5 border-t border-[#B8D4E3]/60 bg-[#F8FBFE]/80 space-y-2.5">
          {!isVendor && (
            <div className="grid grid-cols-2 gap-1.5">
              <a
                href="https://h-one-pos.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-2xl bg-white border border-[#B8D4E3]/70 text-[10px] font-extrabold text-[#1B263B] hover:border-[#2D5A88]"
              >
                <span>H One POS</span>
                <ExternalLink className="w-3 h-3 text-[#2D5A88]" />
              </a>
              <a
                href="https://h-one-hris.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1 px-2.5 py-2 rounded-2xl bg-white border border-[#B8D4E3]/70 text-[10px] font-extrabold text-[#1B263B] hover:border-[#2D5A88]"
              >
                <span>H One HRIS</span>
                <ExternalLink className="w-3 h-3 text-[#2D5A88]" />
              </a>
            </div>
          )}

          <div className="p-3.5 rounded-2xl bg-[#1B263B] text-[#F8FBFE] space-y-2">
            <div className="min-w-0">
              <div className="text-xs font-extrabold truncate">{authUser?.fullName}</div>
              <div className="text-[10px] text-[#B8D4E3] font-semibold">
                {authUser ? ROLE_LABELS[authUser.role] : ''} • {authUser?.email}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="w-full py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-[#F8FBFE] text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Ganti Peran / Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:pl-72 min-h-screen">
        <header className="sticky top-0 z-20 bg-[#F8FBFE]/90 backdrop-blur-md border-b border-[#B8D4E3]/60 px-3 sm:px-6 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka Menu Navigasi"
              className="lg:hidden p-2 -ml-1 rounded-full hover:bg-[#E8F1F8] text-[#1B263B] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="font-extrabold text-sm sm:text-base text-[#1B263B] truncate">
                {navItems.find((n) => location.pathname.startsWith(n.to))?.label ?? 'HOne Spend'}
              </h1>
              {authUser && (
                <span className="hidden sm:inline-flex text-[11px] px-3 py-0.5 rounded-full bg-[#E8F1F8] border border-[#B8D4E3] text-[#2D5A88] font-bold">
                  {ROLE_LABELS[authUser.role]}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[11px] font-bold border border-[#B8D4E3]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#3B82A6]" />
              PostgreSQL RLS Aktif
            </span>
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={loading}
              aria-label="Muat ulang data"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#B8D4E3] text-[#1B263B] text-xs font-bold hover:bg-[#E8F1F8] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#2D5A88] ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sinkronkan</span>
            </button>
          </div>
        </header>

        {toast && (
          <div className="mx-3 sm:mx-6 mt-3 px-4 py-3 rounded-full bg-[#1B263B] text-[#F8FBFE] text-xs font-bold flex items-center justify-between shadow-md">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#B8D4E3]" />
              {toast}
            </span>
            <button type="button" onClick={clearToast} aria-label="Tutup notifikasi" className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#1B263B]/45 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <div className="relative w-76 max-w-[85vw] bg-[#F8FBFE] h-full flex flex-col shadow-2xl z-10 border-r border-[#B8D4E3]">
            <div className="px-4 py-3.5 border-b border-[#B8D4E3]/60 flex items-center justify-between bg-[#E8F1F8]">
              <div className="flex items-center gap-2">
                <img src="/logo-hone.png" alt="H ONE" className="h-6 w-auto object-contain" />
                <span className="px-2 py-0.5 rounded-full bg-[#2D5A88] text-white font-extrabold text-[10px]">
                  SPEND
                </span>
              </div>
              <button
                type="button"
                aria-label="Tutup Menu Navigasi"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-full hover:bg-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-4 py-2.5 rounded-full text-sm font-bold ${
                        isActive ? 'bg-[#2D5A88] text-[#F8FBFE]' : 'text-[#1B263B] hover:bg-[#E8F1F8]'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.badge > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#1B263B] text-[#B8D4E3] text-[11px] font-bold">
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="p-4 border-t border-[#B8D4E3]/60 bg-[#E8F1F8]/60 space-y-2">
              <div className="text-xs font-bold text-[#1B263B]">{authUser?.fullName}</div>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  logout();
                }}
                className="w-full py-2 rounded-full bg-[#1B263B] text-[#F8FBFE] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
