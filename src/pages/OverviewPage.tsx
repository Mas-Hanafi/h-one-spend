import React from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Wallet,
  ClipboardList,
  Receipt,
  AlertTriangle,
  ArrowRight,
  Building2,
} from 'lucide-react';
import { computeBudgetAvailability, formatIDR } from '../lib/spendDomain';
import { tSpend } from '../lib/i18n';
import { useSpendStore } from '../store/useSpendStore';

export const OverviewPage: React.FC = () => {
  const snapshot = useSpendStore((s) => s.snapshot);
  const locale = useSpendStore((s) => s.locale);
  if (!snapshot) {
    return <div className="p-8 text-center text-xs font-bold text-[#4A647D]">Memuat ringkasan eksekutif...</div>;
  }

  const propMap = new Map(snapshot.properties.map((p) => [p.id, p]));
  const deptMap = new Map(snapshot.departments.map((d) => [d.id, d]));

  const budgetRows = snapshot.budgets.map((b) => {
    const metrics = computeBudgetAvailability({
      approvedAmount: Number(b.approved_amount),
      adjustmentAmount: Number(b.adjustment_amount),
      prReservedAmount: Number(b.pr_reserved_amount),
      poCommittedAmount: Number(b.po_committed_amount),
      actualSpentAmount: Number(b.actual_spent_amount),
    });
    return {
      ...b,
      propertyName: propMap.get(b.property_id)?.code || b.property_id,
      deptName: deptMap.get(b.department_id)?.name || b.department_id,
      ...metrics,
    };
  });

  const totalEffectiveBudget = budgetRows.reduce((s, r) => s + r.effectiveBudget, 0);
  const totalOpenCommitments = budgetRows.reduce((s, r) => s + r.openCommitments, 0);
  const totalActualSpent = budgetRows.reduce((s, r) => s + Number(r.actual_spent_amount), 0);
  const totalAvailable = budgetRows.reduce((s, r) => s + r.availableAmount, 0);

  const apOutstanding = snapshot.invoices
    .filter((i) => i.status === 'approved' || i.status === 'partially_paid' || i.status === 'submitted')
    .reduce((s, i) => s + Math.max(0, Number(i.net_payable) - Number(i.paid_amount)), 0);

  const pendingPrs = snapshot.purchaseRequests.filter((p) => p.status === 'pending_approval');
  const unverifiedVendors = snapshot.vendors.filter((v) => !v.bank_verified || v.status !== 'approved');

  const chartData = budgetRows.map((b) => ({
    label: `${b.propertyName} • ${b.category.split(' ')[0]}`,
    Actual: Number(b.actual_spent_amount),
    Komitmen: b.openCommitments,
    Sisa: Math.max(0, b.availableAmount),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B263B]">{tSpend(locale, 'overview.title')}</h2>
          <p className="text-xs text-[#4A647D]">
            {locale === 'id-ID' ? 'Multi-properti hospitality' : 'Multi-property hospitality'}: {snapshot.properties.map((p) => p.name).join(' • ')}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/procurement"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2D5A88] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#1B263B]"
          >
            {tSpend(locale, 'overview.openProcurement')}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-3xl bg-white border border-[#B8D4E3]/70 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-[#4A647D]">
            <span>{tSpend(locale, 'overview.totalBudget')}</span>
            <Wallet className="w-4 h-4 text-[#2D5A88]" />
          </div>
          <div className="text-2xl font-extrabold mt-2 tabular-nums text-[#1B263B]">
            {formatIDR(totalEffectiveBudget)}
          </div>
          <div className="text-[11px] font-bold text-[#3B82A6] mt-1 tabular-nums">
            {tSpend(locale, 'overview.available')}: {formatIDR(totalAvailable)}
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-white border border-[#B8D4E3]/70 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-[#4A647D]">
            <span>{tSpend(locale, 'overview.openCommitments')}</span>
            <ClipboardList className="w-4 h-4 text-[#3B82A6]" />
          </div>
          <div className="text-2xl font-extrabold mt-2 tabular-nums text-[#2D5A88]">
            {formatIDR(totalOpenCommitments)}
          </div>
          <div className="text-[11px] text-[#4A647D] mt-1 tabular-nums">
            Actual Spent: {formatIDR(totalActualSpent)}
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[#E8F1F8] border border-[#B8D4E3] shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-[#1B263B]">
            <span>{tSpend(locale, 'overview.apOutstanding')}</span>
            <Receipt className="w-4 h-4 text-[#2D5A88]" />
          </div>
          <div className="text-2xl font-extrabold mt-2 tabular-nums text-[#1B263B]">
            {formatIDR(apOutstanding)}
          </div>
          <div className="text-[11px] text-[#4A647D] mt-1">
            {snapshot.invoices.length} invoice • {snapshot.payments.length} pelunasan
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-gradient-to-br from-[#1B263B] to-[#2D5A88] text-[#F8FBFE] shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-[#B8D4E3]">
            <span>Antrean Persetujuan & Kontrol</span>
            <AlertTriangle className="w-4 h-4 text-[#B8D4E3]" />
          </div>
          <div className="text-2xl font-extrabold mt-2 tabular-nums">{pendingPrs.length} PR Menunggu</div>
          <div className="text-[11px] text-[#E8F1F8]/90 mt-1">
            {unverifiedVendors.length} vendor menunggu verifikasi Finance
          </div>
        </div>
      </div>

      {/* Budget Chart + Properties */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-4">
          <div>
            <h3 className="font-extrabold text-sm text-[#1B263B]">Realisasi Anggaran per Properti & Departemen</h3>
            <p className="text-[11px] text-[#4A647D]">
              Anti double-counting: PR Reservation → PO Commitment → Actual Spent
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8F1F8" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#4A647D' }} />
                <YAxis tick={{ fontSize: 11, fill: '#4A647D' }} tickFormatter={(v: number) => `${Math.round(v / 1_000_000)}jt`} />
                <Tooltip
                  formatter={(v: number) => formatIDR(v)}
                  contentStyle={{ backgroundColor: '#F8FBFE', borderColor: '#B8D4E3', borderRadius: '16px', fontSize: '12px' }}
                />
                <Bar dataKey="Actual" fill="#1B263B" radius={[8, 8, 0, 0]} />
                <Bar dataKey="Komitmen" fill="#2D5A88" radius={[8, 8, 0, 0]} />
                <Bar dataKey="Sisa" fill="#B8D4E3" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
          <h3 className="font-extrabold text-sm text-[#1B263B] flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#2D5A88]" />
            Entitas & Properti Aktif
          </h3>
          <div className="space-y-3">
            {snapshot.properties.map((p) => (
              <div key={p.id} className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-xs text-[#1B263B]">{p.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F1F8] text-[#2D5A88] font-mono text-[10px] font-bold">
                    {p.code}
                  </span>
                </div>
                <div className="text-[11px] text-[#4A647D]">{p.legal_entity}</div>
                <div className="text-[10px] font-mono text-[#4A647D]">NPWP: {p.npwp} • {p.city}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Budget Detail Table */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B]">Kontrol Anggaran Departemen (FY 2026)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#B8D4E3]/60 text-[#4A647D]">
                <th className="py-2.5 pr-3">Properti / Dept</th>
                <th className="py-2.5 px-3 text-right">Approved + Adj</th>
                <th className="py-2.5 px-3 text-right">PR Reserved</th>
                <th className="py-2.5 px-3 text-right">PO Committed</th>
                <th className="py-2.5 px-3 text-right">Actual Spent</th>
                <th className="py-2.5 px-3 text-right">Available</th>
                <th className="py-2.5 pl-3 text-right">Utilisasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8F1F8]">
              {budgetRows.map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-extrabold text-[#1B263B]">{b.deptName}</div>
                    <div className="text-[10px] text-[#4A647D]">{b.propertyName} • {b.category}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{formatIDR(b.effectiveBudget)}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#4A647D]">{formatIDR(Number(b.pr_reserved_amount))}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-[#2D5A88] font-bold">{formatIDR(Number(b.po_committed_amount))}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-bold">{formatIDR(Number(b.actual_spent_amount))}</td>
                  <td className={`py-2.5 px-3 text-right tabular-nums font-extrabold ${b.isOverBudget ? 'text-[#B91C1C]' : 'text-[#2D5A88]'}`}>
                    {formatIDR(b.availableAmount)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] font-extrabold text-[10px] tabular-nums">
                      {b.utilizationPct}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
