import React, { useState } from 'react';
import {
  Building2,
  Plus,
  ShieldCheck,
  AlertCircle,
  Lock,
  Upload,
} from 'lucide-react';
import { registerVendor, uploadAttachment, verifyVendor } from '../lib/apiClient';
import { computeVendorPerformance, formatDate, formatIDR } from '../lib/spendDomain';
import { tSpend } from '../lib/i18n';
import { useSpendStore } from '../store/useSpendStore';

const ALLOWED_DOC_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

export const VendorsPage: React.FC = () => {
  const authUser = useSpendStore((s) => s.authUser);
  const snapshot = useSpendStore((s) => s.snapshot);
  const locale = useSpendStore((s) => s.locale);
  const refreshData = useSpendStore((s) => s.refreshData);
  const showToast = useSpendStore((s) => s.showToast);

  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Food & Beverage');
  const [npwp, setNpwp] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Jakarta');
  const [bankName, setBankName] = useState('Bank Mandiri');
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');

  if (!snapshot || !authUser) return null;

  const canRegister = ['purchasing', 'finance', 'approver'].includes(authUser.role);
  const isFinance = authUser.role === 'finance';
  const vendorPerf = computeVendorPerformance({
    vendors: snapshot.vendors,
    purchaseOrders: snapshot.purchaseOrders,
    goodsReceipts: snapshot.goodsReceipts,
    invoices: snapshot.invoices,
  });

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setBusy(true);
    try {
      await registerVendor({
        name: name.trim(),
        category,
        npwp: npwp.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        bankName: bankName.trim(),
        bankHolder: bankHolder.trim() || name.trim(),
        bankAccountNumber: bankAccountNumber.trim(),
      });
      await refreshData();
      showToast('Vendor baru terdaftar dengan rekening terenkripsi AES-256-GCM (menunggu verifikasi Finance).');
      setShowForm(false);
      setName('');
      setNpwp('');
      setEmail('');
      setPhone('');
      setBankHolder('');
      setBankAccountNumber('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal mendaftarkan vendor.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDoc = (vendorId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_DOC_TYPES.has(file.type)) {
      setErrMsg('Hanya file PDF, PNG, JPG, atau WEBP yang diizinkan (SVG ditolak demi keamanan).');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setErrMsg('Ukuran dokumen maksimal 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setBusy(true);
      setErrMsg(null);
      try {
        const res = await uploadAttachment({
          entityType: 'vendor',
          entityId: vendorId,
          filename: file.name,
          dataUrl: reader.result,
        });
        showToast(`Dokumen legal tersimpan aman di Neon Object Storage (${res.key}).`);
      } catch (err) {
        setErrMsg(err instanceof Error ? err.message : 'Upload dokumen gagal.');
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B263B]">{tSpend(locale, 'vendors.title')}</h2>
          <p className="text-xs text-[#4A647D]">
            {tSpend(locale, 'vendors.subtitle')}
          </p>
        </div>

        {canRegister && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#2D5A88] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#1B263B] self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Daftarkan Vendor Baru
          </button>
        )}
      </div>

      {/* Vendor Performance Scorecard (Epic 7) */}
      {vendorPerf.length > 0 && (
        <div className="p-4 rounded-[24px] bg-white border border-[#B8D4E3]/70 space-y-2.5">
          <div className="text-xs font-extrabold text-[#1B263B]">{tSpend(locale, 'vendors.perfTitle')}</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {vendorPerf.map((row) => (
              <div key={row.vendorId} className="p-3 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/60 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-extrabold text-[#1B263B] truncate">{row.vendorName}</div>
                  <div className="text-[10px] text-[#4A647D] mt-0.5">
                    {tSpend(locale, 'vendors.perfOrders')}: <strong>{row.poCount}</strong> • {tSpend(locale, 'vendors.perfFulfillment')}:{' '}
                    <strong>{row.fulfillmentRatePct}%</strong> • {tSpend(locale, 'vendors.perfMatch')}:{' '}
                    <strong>{row.cleanMatchRatePct}%</strong>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] text-[#4A647D]">{tSpend(locale, 'vendors.perfBilled')}</div>
                  <div className="font-extrabold text-[#2D5A88] tabular-nums">{formatIDR(row.totalBilledAmount)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {errMsg && (
        <div className="p-3.5 rounded-2xl bg-[#FEE2E2] text-[#991B1B] text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}

      {showForm && canRegister && (
        <form onSubmit={handleRegister} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3] space-y-3">
          <div className="font-extrabold text-sm text-[#1B263B]">Onboarding Vendor Baru</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama Perusahaan Vendor" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-semibold" />
            <input required value={npwp} onChange={(e) => setNpwp(e.target.value)} placeholder="NPWP (mis. 02.111.222.3-012.000)" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-mono" />
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-bold">
              <option value="Food & Beverage">Food & Beverage</option>
              <option value="Housekeeping">Housekeeping</option>
              <option value="Engineering">Engineering</option>
              <option value="Outsourced Services">Outsourced Services</option>
            </select>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Bisnis Vendor" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs" />
            <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telepon" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-mono" />
            <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="Kota" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs" />
            <input required value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Nama Bank (mis. Bank BCA)" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs" />
            <input required value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} placeholder="Nama Pemilik Rekening" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs" />
            <input required value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} placeholder="Nomor Rekening (dienkripsi server)" className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-mono" />
          </div>
          <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-full bg-[#1B263B] text-white text-xs font-extrabold hover:bg-[#2D5A88] cursor-pointer">
            Simpan Vendor (Enkripsi Rekening)
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {snapshot.vendors.map((v) => (
          <div key={v.id} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-extrabold text-[#2D5A88]">{v.code} • {v.category}</div>
                <div className="font-extrabold text-sm text-[#1B263B] mt-0.5 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#2D5A88] shrink-0" />
                  {v.name}
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${
                  v.status === 'approved' ? 'bg-[#E8F1F8] text-[#2D5A88]' : 'bg-[#FEF3C7] text-[#92400E]'
                }`}
              >
                {v.status.replace('_', ' ')}
              </span>
            </div>

            <div className="text-[11px] text-[#4A647D] space-y-0.5">
              <div className="font-mono">NPWP: {v.npwp}</div>
              <div>{v.email} • {v.phone} ({v.city})</div>
              <div>SLA Score: <strong className="text-[#1B263B]">{v.sla_score}%</strong> • Kontrak s/d: {formatDate(v.contract_end_date)}</div>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1B263B] flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5 text-[#2D5A88]" />
                  {v.bank_name} ({v.bank_account_masked})
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    v.bank_verified ? 'bg-[#E8F1F8] text-[#2D5A88]' : 'bg-[#FEE2E2] text-[#991B1B]'
                  }`}
                >
                  {v.bank_verified ? 'Bank Verified' : 'Belum Verified'}
                </span>
              </div>
              <div className="text-[10px] text-[#4A647D]">a.n. {v.bank_holder}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isFinance && (!v.bank_verified || v.status !== 'approved') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await verifyVendor(v.id, 'approved', true);
                      await refreshData();
                      showToast(`Vendor ${v.name} & rekening bank resmi terverifikasi Finance!`);
                    } catch (err) {
                      setErrMsg(err instanceof Error ? err.message : 'Verifikasi gagal.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-bold hover:bg-[#1B263B] cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verifikasi Bank & Approve
                </button>
              )}

              {canRegister && (
                <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[11px] font-bold hover:bg-[#D5E6F4] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#2D5A88]" />
                  Upload Legal (S3)
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadDoc(v.id, e)}
                  />
                </label>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
