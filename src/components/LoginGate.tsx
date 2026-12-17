import React, { useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Mail,
  Building2,
  ClipboardCheck,
  ShoppingCart,
  Landmark,
  Eye,
  Truck,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { loginSpend } from '../lib/apiClient';
import { tSpend } from '../lib/i18n';
import { useSpendStore } from '../store/useSpendStore';

const INTERNAL_PERSONAS = [
  {
    email: 'requester@hone-demo.id',
    pin: '1001',
    roleLabel: 'Requester (F&B)',
    name: 'Rendra Mahesa',
    desc: 'Buat & ajukan PR departemen. Dilarang approve PR sendiri (SoD).',
    icon: ClipboardCheck,
  },
  {
    email: 'approver@hone-demo.id',
    pin: '2002',
    roleLabel: 'GM / Approver',
    name: 'Nadia Kusuma',
    desc: 'Approval Inbox (Approve/Return/Reject PR), kontrol budget properti.',
    icon: Building2,
  },
  {
    email: 'purchasing@hone-demo.id',
    pin: '3003',
    roleLabel: 'Purchasing Officer',
    name: 'Bima Pradipta',
    desc: 'Terbitkan RFQ, perbandingan bid, Award & terbitkan PO, Goods Receipt.',
    icon: ShoppingCart,
  },
  {
    email: 'finance@hone-demo.id',
    pin: '4004',
    roleLabel: 'Finance AP & Tax',
    name: 'Siti Rahmawati',
    desc: 'Verifikasi bank vendor, 3-Way Match (PPN+PPh 23), AP, Bayar & Jurnal.',
    icon: Landmark,
  },
  {
    email: 'auditor@hone-demo.id',
    pin: '5005',
    roleLabel: 'Internal Auditor',
    name: 'Hendra Wijaya',
    desc: 'Akses Read-Only: telusur rantai PR→Jurnal & ekspor CSV audit.',
    icon: Eye,
  },
];

const VENDOR_PERSONAS = [
  {
    email: 'vendor.kopi@supplier-demo.id',
    pin: '7001',
    roleLabel: 'Vendor Portal A',
    name: 'PT Nusantara Roastery Sejahtera',
    desc: 'Terisolasi penuh: ikut RFQ undangan, kirim quotation, konfirmasi PO & invoice.',
    icon: Truck,
  },
  {
    email: 'vendor.linen@supplier-demo.id',
    pin: '7002',
    roleLabel: 'Vendor Portal B',
    name: 'CV Graha Linen & Laundry',
    desc: 'Terisolasi penuh dari Vendor A: ajukan penawaran, submit invoice & cek bayar.',
    icon: Truck,
  },
];

export const LoginGate: React.FC = () => {
  const setAuthUser = useSpendStore((s) => s.setAuthUser);
  const locale = useSpendStore((s) => s.locale);
  const setLocale = useSpendStore((s) => s.setLocale);
  const [workspaceTab, setWorkspaceTab] = useState<'internal' | 'vendor'>('internal');
  const [email, setEmail] = useState(INTERNAL_PERSONAS[3].email);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const personas = workspaceTab === 'internal' ? INTERNAL_PERSONAS : VENDOR_PERSONAS;

  const handleSelectPersona = (targetEmail: string) => {
    setEmail(targetEmail);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !/^\d{4,8}$/.test(pin.trim())) {
      setError(tSpend(locale, 'login.invalidInput'));
      return;
    }
    setLoading(true);
    try {
      const session = await loginSpend(email.trim(), pin.trim());
      setAuthUser(session.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke HOne Spend.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-5 bg-white rounded-[32px] border border-[#B8D4E3]/70 shadow-[0_24px_60px_-24px_rgba(27,38,59,0.22)] overflow-hidden">
        {/* Left Hero — Deep Midnight Navy to Royal Sapphire */}
        <div className="lg:col-span-2 bg-gradient-to-br from-[#1B263B] via-[#223B5C] to-[#2D5A88] text-[#F8FBFE] p-7 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <img src="/logo-hone.png" alt="H ONE" className="h-7 w-auto brightness-0 invert select-none" />
              <span className="px-2.5 py-0.5 rounded-full bg-[#3B82A6] text-[#F8FBFE] font-extrabold text-[10px] tracking-widest uppercase">
                SPEND
              </span>
            </div>

            <div className="space-y-2 pt-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/12 text-[#B8D4E3] text-[11px] font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                Hospitality Procurement & Finance OS
              </div>
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight">
                {tSpend(locale, 'login.heroTitle')}
              </h1>
              <p className="text-xs text-[#E8F1F8]/85 leading-relaxed">
                {tSpend(locale, 'login.heroDesc')}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-4 border-t border-white/15 text-[11px] text-[#E8F1F8]/90">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#B8D4E3] shrink-0" />
              <span>PostgreSQL 18 + Strict Tenant RLS + AES-256-GCM Bank Vault</span>
            </div>
            <div className="text-[10px] text-[#B8D4E3] font-mono leading-relaxed">
              Demo Internal: Req 1001 • GM 2002 • Purc 3003 • Fin 4004 • Audit 5005
              <br />
              Demo Vendor: Roastery 7001 • Graha Linen 7002
            </div>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-3 p-6 sm:p-8 bg-[#F8FBFE] flex flex-col justify-center space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-[#1B263B]">{tSpend(locale, 'login.heading')}</h2>
              <p className="text-xs text-[#4A647D] mt-0.5">
                {tSpend(locale, 'login.subheading')}
              </p>
            </div>
            <div className="inline-flex p-0.5 rounded-full bg-[#E8F1F8] border border-[#B8D4E3]/70 shrink-0" role="group" aria-label="Language switcher">
              <button
                type="button"
                onClick={() => setLocale('en-US')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold cursor-pointer ${
                  locale === 'en-US' ? 'bg-[#2D5A88] text-white' : 'text-[#1B263B]'
                }`}
              >
                EN (US)
              </button>
              <button
                type="button"
                onClick={() => setLocale('id-ID')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold cursor-pointer ${
                  locale === 'id-ID' ? 'bg-[#2D5A88] text-white' : 'text-[#1B263B]'
                }`}
              >
                ID
              </button>
            </div>
          </div>

          {/* Workspace Switcher Pills */}
          <div className="inline-flex p-1 rounded-full bg-[#E8F1F8] border border-[#B8D4E3]/70 self-start">
            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('internal');
                setEmail(INTERNAL_PERSONAS[3].email);
                setError(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                workspaceTab === 'internal'
                  ? 'bg-[#2D5A88] text-[#F8FBFE] shadow-sm'
                  : 'text-[#1B263B] hover:bg-white/70'
              }`}
            >
              {tSpend(locale, 'login.tabInternal')}
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('vendor');
                setEmail(VENDOR_PERSONAS[0].email);
                setError(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                workspaceTab === 'vendor'
                  ? 'bg-[#2D5A88] text-[#F8FBFE] shadow-sm'
                  : 'text-[#1B263B] hover:bg-white/70'
              }`}
            >
              {tSpend(locale, 'login.tabVendor')}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {personas.map((p) => {
                const Icon = p.icon;
                const active = email.toLowerCase() === p.email.toLowerCase();
                return (
                  <button
                    key={p.email}
                    type="button"
                    onClick={() => handleSelectPersona(p.email)}
                    className={`text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer ${
                      active
                        ? 'border-[#2D5A88] bg-[#E8F1F8] shadow-xs'
                        : 'border-[#B8D4E3]/50 bg-white hover:border-[#3B82A6]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-extrabold text-xs text-[#1B263B]">
                        <Icon className="w-4 h-4 text-[#2D5A88] shrink-0" />
                        <span className="truncate">{p.roleLabel}</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white text-[#2D5A88] border border-[#B8D4E3]/70 shrink-0 whitespace-nowrap">
                        PIN {p.pin}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-[#2D5A88] mt-1 truncate">{p.name}</div>
                    <div className="text-[10px] text-[#4A647D] mt-0.5 leading-snug">{p.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[#1B263B] block mb-1.5">{tSpend(locale, 'login.emailLabel')}</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#2D5A88] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-2xl border border-[#B8D4E3] bg-white pl-10 pr-3 py-2.5 text-xs font-semibold text-[#1B263B] focus:outline-none focus:ring-2 focus:ring-[#3B82A6]"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-[#1B263B] block mb-1.5">{tSpend(locale, 'login.pinLabel')}</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#2D5A88] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder={tSpend(locale, 'login.pinPlaceholder')}
                    className="w-full rounded-2xl border border-[#B8D4E3] bg-white pl-10 pr-3 py-2.5 text-sm font-extrabold tracking-[0.25em] text-[#1B263B] focus:outline-none focus:ring-2 focus:ring-[#3B82A6]"
                  />
                </div>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-2xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-full bg-[#2D5A88] text-[#F8FBFE] text-sm font-extrabold hover:bg-[#1B263B] shadow-md transition-all disabled:opacity-60 cursor-pointer"
            >
              {loading ? tSpend(locale, 'login.submitting') : tSpend(locale, 'login.submit')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
