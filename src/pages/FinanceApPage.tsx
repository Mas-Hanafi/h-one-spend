import React, { useState } from 'react';
import {
  CheckCircle2,
  Banknote,
  Download,
  AlertCircle,
  FileCheck2,
} from 'lucide-react';
import { approveInvoice, recordPayment } from '../lib/apiClient';
import {
  buildCsvContent,
  computeApAging,
  formatDate,
  formatIDR,
  PPH_RATES,
} from '../lib/spendDomain';
import { tSpend } from '../lib/i18n';
import { useSpendStore } from '../store/useSpendStore';

export const FinanceApPage: React.FC = () => {
  const authUser = useSpendStore((s) => s.authUser);
  const snapshot = useSpendStore((s) => s.snapshot);
  const locale = useSpendStore((s) => s.locale);
  const refreshData = useSpendStore((s) => s.refreshData);
  const showToast = useSpendStore((s) => s.showToast);

  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [bankRef, setBankRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (!snapshot || !authUser) return null;

  const isFinance = authUser.role === 'finance';
  const aging = computeApAging(snapshot.invoices);

  const handleExportApCsv = () => {
    const headers = [
      'No Invoice',
      'No Faktur Pajak',
      'Vendor',
      'Jatuh Tempo',
      '3-Way Match',
      'Subtotal',
      'PPN Masukan',
      'Jenis PPh',
      'Potongan PPh',
      'Gross Invoice',
      'Net Payable',
      'Sudah Dibayar',
      'Sisa AP',
      'Status',
    ];
    const rows = snapshot.invoices.map((inv) => [
      inv.invoice_number,
      inv.faktur_pajak_no || '-',
      inv.vendor_name,
      formatDate(inv.due_date),
      inv.match_status,
      Number(inv.subtotal),
      Number(inv.ppn_amount),
      inv.pph_type,
      Number(inv.pph_amount),
      Number(inv.gross_amount),
      Number(inv.net_payable),
      Number(inv.paid_amount),
      Math.max(0, Number(inv.net_payable) - Number(inv.paid_amount)),
      inv.status.toUpperCase(),
    ]);
    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hone-spend-ap-pajak-2026.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setErrMsg(null);
    setBusy(true);
    try {
      await fn();
      await refreshData();
      showToast(okMsg);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Operasi finance gagal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B263B]">{tSpend(locale, 'finance.title')}</h2>
          <p className="text-xs text-[#4A647D]">
            {tSpend(locale, 'finance.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportApCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#E8F1F8] border border-[#B8D4E3] text-[#1B263B] text-xs font-extrabold hover:bg-[#D5E6F4] self-start cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#2D5A88]" />
          {tSpend(locale, 'finance.exportCsv')}
        </button>
      </div>

      {/* AP Aging & Payment Forecast (Epic 7) */}
      <div className="p-4 rounded-[24px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <div className="flex items-center justify-between text-xs font-extrabold text-[#1B263B]">
          <span>{tSpend(locale, 'finance.agingTitle')}</span>
          <span className="font-mono text-[#2D5A88] tabular-nums">
            {aging.openInvoiceCount} open • {formatIDR(aging.totalOutstandingAmount)}
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/60">
            <div className="text-[10px] font-bold text-[#4A647D]">{tSpend(locale, 'finance.agingCurrent')}</div>
            <div className="font-extrabold text-[#1B263B] tabular-nums mt-0.5">{formatIDR(aging.currentAmount)}</div>
          </div>
          <div className="p-3 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/60">
            <div className="text-[10px] font-bold text-[#4A647D]">{tSpend(locale, 'finance.aging1_30')}</div>
            <div className="font-extrabold text-[#2D5A88] tabular-nums mt-0.5">{formatIDR(aging.overdue1To30Amount)}</div>
          </div>
          <div className="p-3 rounded-2xl bg-[#FEF3C7]/45 border border-[#F59E0B]/30">
            <div className="text-[10px] font-bold text-[#92400E]">{tSpend(locale, 'finance.aging31_60')}</div>
            <div className="font-extrabold text-[#92400E] tabular-nums mt-0.5">{formatIDR(aging.overdue31To60Amount)}</div>
          </div>
          <div className="p-3 rounded-2xl bg-[#FEE2E2]/55 border border-[#DC2626]/25">
            <div className="text-[10px] font-bold text-[#991B1B]">{tSpend(locale, 'finance.aging60Plus')}</div>
            <div className="font-extrabold text-[#991B1B] tabular-nums mt-0.5">{formatIDR(aging.overdue60PlusAmount)}</div>
          </div>
        </div>
      </div>

      {errMsg && (
        <div className="p-3.5 rounded-2xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}

      {/* Invoices List */}
      <div className="space-y-3">
        {snapshot.invoices.map((inv) => {
          const outstanding = Math.max(0, Number(inv.net_payable) - Number(inv.paid_amount));
          const pphMeta = PPH_RATES[inv.pph_type] ?? PPH_RATES.NONE;
          return (
            <div key={inv.id} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-[#2D5A88]">{inv.invoice_number}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        inv.match_status === 'matched'
                          ? 'bg-[#E8F1F8] text-[#2D5A88]'
                          : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      3-Way: {inv.match_status.replace('_', ' ')}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        inv.status === 'paid'
                          ? 'bg-[#1B263B] text-[#B8D4E3]'
                          : inv.status === 'approved'
                          ? 'bg-[#E8F1F8] text-[#1B263B]'
                          : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      {inv.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="font-extrabold text-sm text-[#1B263B]">{inv.vendor_name}</div>
                  <div className="text-[11px] text-[#4A647D] font-mono">
                    Faktur Pajak: {inv.faktur_pajak_no || 'Belum diisi'} • Jatuh Tempo: {formatDate(inv.due_date)}
                  </div>
                  <div className="text-xs text-[#4A647D] flex flex-wrap gap-3 pt-0.5 tabular-nums">
                    <span>Subtotal: <strong>{formatIDR(Number(inv.subtotal))}</strong></span>
                    <span>PPN ({inv.ppn_rate}%): <strong>{formatIDR(Number(inv.ppn_amount))}</strong></span>
                    <span>
                      {pphMeta.label}: <strong className="text-[#991B1B]">-{formatIDR(Number(inv.pph_amount))}</strong>
                    </span>
                  </div>
                  <details className="pt-1">
                    <summary className="text-[11px] font-bold text-[#2D5A88] cursor-pointer select-none">
                      Lihat lampiran faktur / bukti invoice
                    </summary>
                    <img
                      src="/demo-invoice.svg"
                      alt={`Lampiran invoice ${inv.invoice_number}`}
                      className="mt-2 w-full max-w-sm rounded-2xl border border-[#B8D4E3]"
                      loading="lazy"
                    />
                  </details>
                </div>

                <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2 shrink-0">
                  <div className="text-right">
                    <div className="text-[10px] font-bold text-[#4A647D] uppercase">Net Payable ke Vendor</div>
                    <div className="text-lg font-extrabold text-[#1B263B] tabular-nums">
                      {formatIDR(Number(inv.net_payable))}
                    </div>
                    {outstanding > 0 && inv.status !== 'paid' && (
                      <div className="text-[11px] font-bold text-[#2D5A88] tabular-nums">
                        Sisa AP: {formatIDR(outstanding)}
                      </div>
                    )}
                  </div>

                  {isFinance && (inv.status === 'submitted' || inv.status === 'exception') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => approveInvoice(inv.id),
                          `Invoice ${inv.invoice_number} disetujui & Jurnal AP seimbang otomatis diposting!`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2D5A88] text-white text-xs font-extrabold hover:bg-[#1B263B] cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Approve AP & Post Jurnal
                    </button>
                  )}

                  {isFinance && (inv.status === 'approved' || inv.status === 'partially_paid') && outstanding > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingInvoiceId(payingInvoiceId === inv.id ? null : inv.id);
                        setPayAmount(String(outstanding));
                        setBankRef(`TRF-${inv.invoice_number.slice(-4)}-${Date.now().toString().slice(-4)}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1B263B] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#2D5A88] cursor-pointer"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      Bayar AP (Partial/Full)
                    </button>
                  )}
                </div>
              </div>

              {payingInvoiceId === inv.id && isFinance && (
                <div className="p-4 rounded-2xl bg-[#E8F1F8]/70 border border-[#B8D4E3] flex flex-wrap gap-2 items-center">
                  <input
                    type="number"
                    min={1}
                    max={outstanding}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Nominal bayar (Rp)"
                    className="w-44 rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-extrabold tabular-nums"
                  />
                  <input
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                    placeholder="No. Referensi Transfer Bank"
                    className="flex-1 min-w-[200px] rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await runAction(
                        () =>
                          recordPayment({
                            invoiceId: inv.id,
                            amount: Number(payAmount) || outstanding,
                            bankReference: bankRef.trim(),
                            paymentMethod: 'BANK_TRANSFER',
                          }),
                        `Pembayaran untuk ${inv.invoice_number} terkonfirmasi & Jurnal Pelunasan diposting!`
                      );
                      setPayingInvoiceId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-extrabold hover:bg-[#1B263B] cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Konfirmasi Bayar
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Payments History */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B]">Riwayat Pelunasan AP ({snapshot.payments.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#B8D4E3]/60 text-[#4A647D]">
                <th className="py-2 pr-3">No. Payment</th>
                <th className="py-2 px-3">Vendor</th>
                <th className="py-2 px-3">Referensi Bank</th>
                <th className="py-2 px-3">Tanggal</th>
                <th className="py-2 pl-3 text-right">Nominal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8F1F8]">
              {snapshot.payments.map((pay) => (
                <tr key={pay.id}>
                  <td className="py-2.5 pr-3 font-mono font-bold text-[#2D5A88]">{pay.payment_number}</td>
                  <td className="py-2.5 px-3 font-bold text-[#1B263B]">{pay.vendor_name}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#4A647D]">{pay.bank_reference}</td>
                  <td className="py-2.5 px-3 text-[#4A647D]">{formatDate(pay.payment_date)}</td>
                  <td className="py-2.5 pl-3 text-right font-extrabold tabular-nums text-[#1B263B]">
                    {formatIDR(Number(pay.amount))}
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
