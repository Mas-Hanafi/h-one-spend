import React from 'react';
import { ShieldCheck, BookOpen, Download, Link2, CheckCircle2 } from 'lucide-react';
import { buildCsvContent, formatDate, formatDateTime, formatIDR } from '../lib/spendDomain';
import { useSpendStore } from '../store/useSpendStore';

export const AuditTracePage: React.FC = () => {
  const snapshot = useSpendStore((s) => s.snapshot);
  if (!snapshot) return null;

  const handleExportAuditCsv = () => {
    const headers = ['Waktu', 'Aktor', 'Role', 'Aksi', 'Tipe Entitas', 'ID Entitas', 'Ringkasan'];
    const rows = snapshot.auditEvents.map((e) => [
      formatDateTime(e.occurred_at),
      e.actor_name,
      e.actor_role,
      e.action,
      e.entity_type,
      e.entity_id,
      e.summary,
    ]);
    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hone-spend-audit-trail.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B263B]">Audit Trail, Traceability & Immutable GL Journals</h2>
          <p className="text-xs text-[#4A647D]">
            Penelusuran end-to-end PR → RFQ → PO → GR → Invoice → Payment → Jurnal Double-Entry seimbang (Read-Only Auditor compliant).
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportAuditCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1B263B] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#2D5A88] self-start cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Ekspor CSV Audit Trail
        </button>
      </div>

      {/* End-to-End Traceability Cards */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B] flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#2D5A88]" />
          Rantai Telusur Transaksi End-to-End (PO → GR → Invoice → Payment)
        </h3>
        <div className="space-y-3">
          {snapshot.purchaseOrders.map((po) => {
            const gr = snapshot.goodsReceipts.find((g) => g.po_id === po.id);
            const inv = snapshot.invoices.find((i) => i.po_id === po.id);
            const pay = inv ? snapshot.payments.find((p) => p.invoice_id === inv.id) : undefined;
            const jrn = inv ? snapshot.journals.find((j) => j.source_id === inv.id) : undefined;
            return (
              <div
                key={po.id}
                className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs"
              >
                <div>
                  <div className="text-[10px] font-bold text-[#4A647D]">1. Purchase Order</div>
                  <div className="font-mono font-extrabold text-[#2D5A88]">{po.po_number}</div>
                  <div className="text-[10px] text-[#4A647D] truncate">{po.vendor_name}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-[#4A647D]">2. Receiving / BAST</div>
                  <div className="font-mono font-bold text-[#1B263B]">{gr ? gr.gr_number : 'Belum terima'}</div>
                  <div className="text-[10px] text-[#4A647D]">{gr ? gr.delivery_note_no : '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-[#4A647D]">3. Invoice (3-Way)</div>
                  <div className="font-mono font-bold text-[#1B263B]">{inv ? inv.invoice_number : 'Menunggu'}</div>
                  <div className="text-[10px] text-[#2D5A88] uppercase font-bold">{inv ? inv.match_status : '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-[#4A647D]">4. Pembayaran</div>
                  <div className="font-mono font-bold text-[#1B263B]">{pay ? pay.payment_number : 'Belum bayar'}</div>
                  <div className="text-[10px] text-[#4A647D] tabular-nums">{pay ? formatIDR(Number(pay.amount)) : '-'}</div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-[#4A647D]">5. Jurnal GL</div>
                  <div className="font-mono font-bold text-[#1B263B]">{jrn ? jrn.journal_number : '-'}</div>
                  <div className="text-[10px] text-[#2D5A88] font-bold">{jrn ? 'Balanced & Immutable' : '-'}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Immutable Double-Entry Journals */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B] flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#2D5A88]" />
          Jurnal Double-Entry Immutable ({snapshot.journals.length})
        </h3>
        <div className="space-y-3">
          {snapshot.journals.map((j) => (
            <div key={j.id} className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-extrabold text-[#2D5A88] mr-2">{j.journal_number}</span>
                  <span className="text-xs font-bold text-[#1B263B]">{j.description}</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold">
                  <CheckCircle2 className="w-3 h-3 text-[#2D5A88]" />
                  Balanced • {formatDate(j.posting_date)}
                </span>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#4A647D] border-b border-[#B8D4E3]/50">
                    <th className="py-1 text-left">COA</th>
                    <th className="py-1 text-left">Akun</th>
                    <th className="py-1 text-right">Debit</th>
                    <th className="py-1 text-right">Kredit</th>
                  </tr>
                </thead>
                <tbody>
                  {j.lines.map((l, idx) => (
                    <tr key={`${j.id}-${idx}`}>
                      <td className="py-1 font-mono text-[11px] text-[#4A647D]">{l.coa}</td>
                      <td className="py-1 font-semibold text-[#1B263B]">{l.accountName}</td>
                      <td className="py-1 text-right tabular-nums">{l.debit > 0 ? formatIDR(l.debit) : '-'}</td>
                      <td className="py-1 text-right tabular-nums">{l.credit > 0 ? formatIDR(l.credit) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Events Log */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2D5A88]" />
          Immutable Audit Events ({snapshot.auditEvents.length})
        </h3>
        <div className="space-y-2">
          {snapshot.auditEvents.slice(0, 30).map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-[#E8F1F8] last:border-0 text-xs"
            >
              <div>
                <span className="px-2 py-0.5 rounded-full bg-[#E8F1F8] text-[#2D5A88] font-mono text-[10px] font-extrabold mr-2">
                  {ev.action}
                </span>
                <span className="font-bold text-[#1B263B]">{ev.actor_name}</span>
                <span className="text-[#4A647D] ml-2">{ev.summary}</span>
              </div>
              <span className="font-mono text-[10px] text-[#4A647D]">{formatDateTime(ev.occurred_at)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
