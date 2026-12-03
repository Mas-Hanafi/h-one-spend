import React, { useState } from 'react';
import {
  Truck,
  Send,
  CheckCircle2,
  Receipt,
  AlertCircle,
  Lock,
  Upload,
} from 'lucide-react';
import {
  acknowledgePo,
  submitInvoice,
  submitVendorQuotation,
  uploadAttachment,
} from '../lib/apiClient';
import {
  computeIndonesianInvoiceTax,
  formatDate,
  formatIDR,
  PPH_RATES,
  type PphType,
} from '../lib/spendDomain';
import { useSpendStore } from '../store/useSpendStore';

export const VendorPortalPage: React.FC = () => {
  const snapshot = useSpendStore((s) => s.snapshot);
  const refreshData = useSpendStore((s) => s.refreshData);
  const showToast = useSpendStore((s) => s.showToast);

  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Quotation form per RFQ
  const [quotingRfqId, setQuotingRfqId] = useState<string | null>(null);
  const [quoSubtotal, setQuoSubtotal] = useState('11200000');
  const [quoShip, setQuoShip] = useState('0');
  const [quoLead, setQuoLead] = useState('2');
  const [quoNotes, setQuoNotes] = useState('');

  // Invoice submission form per PO
  const [invoicingPoId, setInvoicingPoId] = useState<string | null>(null);
  const [invNumber, setInvNumber] = useState('');
  const [fakturNo, setFakturNo] = useState('010.008-26.44910999');
  const [invSubtotal, setInvSubtotal] = useState('');
  const [invPphType, setInvPphType] = useState<PphType>('NONE');
  const [invAttachmentKey, setInvAttachmentKey] = useState<string | undefined>(undefined);

  if (!snapshot) return null;

  const myVendor = snapshot.vendors[0];
  const taxPreview = computeIndonesianInvoiceTax({
    subtotal: Number(invSubtotal) || 0,
    ppnRate: 11,
    pphType: invPphType,
  });

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setErrMsg(null);
    setBusy(true);
    try {
      await fn();
      await refreshData();
      showToast(okMsg);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Operasi gagal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Vendor Identity Banner */}
      {myVendor && (
        <div className="p-6 rounded-[28px] bg-gradient-to-r from-[#1B263B] to-[#2D5A88] text-[#F8FBFE] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/15 text-[#B8D4E3] text-[10px] font-extrabold uppercase">
              <Truck className="w-3.5 h-3.5" />
              Portal Vendor Terisolasi • {myVendor.code}
            </div>
            <h2 className="text-xl font-extrabold">{myVendor.name}</h2>
            <p className="text-xs text-[#E8F1F8]/85">
              NPWP: {myVendor.npwp} • Kategori: {myVendor.category} • SLA: {myVendor.sla_score}%
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 text-xs space-y-0.5">
            <div className="flex items-center gap-1.5 font-bold text-[#B8D4E3]">
              <Lock className="w-3.5 h-3.5" />
              {myVendor.bank_name} ({myVendor.bank_account_masked})
            </div>
            <div className="text-[11px]">
              Status Rekening: <strong>{myVendor.bank_verified ? 'Terverifikasi Finance' : 'Menunggu Verifikasi'}</strong>
            </div>
          </div>
        </div>
      )}

      {errMsg && (
        <div className="p-3.5 rounded-2xl bg-[#FEE2E2] text-[#991B1B] text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}

      {/* 1. Invited RFQs */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B]">Undangan RFQ Aktif ({snapshot.rfqs.length})</h3>
        {snapshot.rfqs.length === 0 ? (
          <div className="text-xs text-[#4A647D]">Belum ada undangan RFQ untuk vendor Anda.</div>
        ) : (
          <div className="space-y-3">
            {snapshot.rfqs.map((rfq) => {
              const myQuotes = snapshot.quotations.filter((q) => q.rfq_id === rfq.id);
              return (
                <div key={rfq.id} className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-extrabold text-[#2D5A88] mr-2">{rfq.rfq_number}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold uppercase">
                        {rfq.status}
                      </span>
                      <div className="font-extrabold text-sm text-[#1B263B] mt-0.5">{rfq.title}</div>
                      <div className="text-[11px] text-[#4A647D]">
                        Deadline: {formatDate(rfq.deadline)} • Penawaran Anda: {myQuotes.length} versi
                      </div>
                    </div>
                    {rfq.status === 'published' && (
                      <button
                        type="button"
                        onClick={() => setQuotingRfqId(quotingRfqId === rfq.id ? null : rfq.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2D5A88] text-white text-xs font-bold hover:bg-[#1B263B] cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Kirim Penawaran (v{myQuotes.length + 1})
                      </button>
                    )}
                  </div>

                  {quotingRfqId === rfq.id && (
                    <div className="p-4 rounded-2xl bg-[#E8F1F8]/70 border border-[#B8D4E3] grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input type="number" value={quoSubtotal} onChange={(e) => setQuoSubtotal(e.target.value)} placeholder="Subtotal (Rp)" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-bold tabular-nums" />
                      <input type="number" value={quoShip} onChange={(e) => setQuoShip(e.target.value)} placeholder="Ongkir (Rp)" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs tabular-nums" />
                      <input type="number" value={quoLead} onChange={(e) => setQuoLead(e.target.value)} placeholder="Lead time (hari)" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs tabular-nums" />
                      <input value={quoNotes} onChange={(e) => setQuoNotes(e.target.value)} placeholder="Catatan penawaran..." className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs" />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await runAction(
                            () =>
                              submitVendorQuotation(rfq.id, {
                                subtotal: Number(quoSubtotal) || 0,
                                shippingFee: Number(quoShip) || 0,
                                leadTimeDays: Number(quoLead) || 2,
                                paymentTerms: 'NET 14',
                                notes: quoNotes.trim(),
                              }),
                            `Penawaran harga untuk ${rfq.rfq_number} berhasil dikirim ke Purchasing!`
                          );
                          setQuotingRfqId(null);
                        }}
                        className="sm:col-span-4 py-2 rounded-full bg-[#1B263B] text-white text-xs font-extrabold hover:bg-[#2D5A88] cursor-pointer"
                      >
                        Submit Penawaran Harga (+ PPN 11%)
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. My Purchase Orders & Invoice Submission */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B]">Purchase Orders Masuk ({snapshot.purchaseOrders.length})</h3>
        <div className="space-y-3">
          {snapshot.purchaseOrders.map((po) => (
            <div key={po.id} className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-extrabold text-[#2D5A88] mr-2">{po.po_number}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold uppercase">
                    {po.status.replace('_', ' ')}
                  </span>
                  <div className="text-xs text-[#4A647D] mt-1 tabular-nums">
                    Total PO: <strong className="text-[#1B263B]">{formatIDR(Number(po.total_amount))}</strong> • Termin {po.payment_terms}
                  </div>
                </div>
                <div className="flex gap-2">
                  {po.status === 'issued' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(() => acknowledgePo(po.id), `PO ${po.po_number} berhasil dikonfirmasi!`)
                      }
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Acknowledge PO
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setInvoicingPoId(invoicingPoId === po.id ? null : po.id);
                      setInvNumber(`INV-${po.po_number.slice(-4)}-${Date.now().toString().slice(-3)}`);
                      setInvSubtotal(String(po.subtotal));
                      setInvPphType(po.po_type === 'service' ? 'PPH23_2' : 'NONE');
                      setInvAttachmentKey(undefined);
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#1B263B] text-white text-xs font-bold cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    Ajukan Invoice
                  </button>
                </div>
              </div>

              {invoicingPoId === po.id && (
                <div className="p-4 rounded-2xl bg-[#E8F1F8]/70 border border-[#B8D4E3] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input value={invNumber} onChange={(e) => setInvNumber(e.target.value)} placeholder="No. Invoice Vendor" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-mono font-bold" />
                    <input value={fakturNo} onChange={(e) => setFakturNo(e.target.value)} placeholder="No. Faktur Pajak" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-mono" />
                    <input type="number" value={invSubtotal} onChange={(e) => setInvSubtotal(e.target.value)} placeholder="Subtotal (Rp)" className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-bold tabular-nums" />
                    <select value={invPphType} onChange={(e) => setInvPphType(e.target.value as PphType)} className="rounded-full border border-[#B8D4E3] bg-white px-3 py-1.5 text-xs font-bold">
                      {Object.entries(PPH_RATES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="tabular-nums text-[#1B263B]">
                      PPN 11%: <strong>{formatIDR(taxPreview.ppnAmount)}</strong> • Potongan PPh:{' '}
                      <strong className="text-[#991B1B]">-{formatIDR(taxPreview.pphAmount)}</strong> • Net Payable:{' '}
                      <strong className="text-[#2D5A88]">{formatIDR(taxPreview.netPayable)}</strong>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#B8D4E3] text-[11px] font-bold cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-[#2D5A88]" />
                        {invAttachmentKey ? 'Lampiran S3 OK' : 'Lampiran PDF/JPG'}
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const reader = new FileReader();
                            reader.onload = async () => {
                              if (typeof reader.result !== 'string') return;
                              try {
                                const res = await uploadAttachment({
                                  entityType: 'invoice',
                                  entityId: po.id,
                                  filename: f.name,
                                  dataUrl: reader.result,
                                });
                                setInvAttachmentKey(res.key);
                                showToast('Lampiran invoice tersimpan di Neon Object Storage!');
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Upload gagal.');
                              }
                            };
                            reader.readAsDataURL(f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await runAction(
                            () =>
                              submitInvoice({
                                poId: po.id,
                                invoiceNumber: invNumber.trim(),
                                fakturPajakNo: fakturNo.trim(),
                                subtotal: Number(invSubtotal) || Number(po.subtotal),
                                ppnRate: 11,
                                pphType: invPphType,
                                dueDays: 14,
                                attachmentKey: invAttachmentKey,
                              }),
                            `Invoice ${invNumber} dikirim ke Finance AP untuk 3-Way Match!`
                          );
                          setInvoicingPoId(null);
                        }}
                        className="px-4 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-extrabold cursor-pointer"
                      >
                        Kirim Invoice
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 3. My Invoices & Payment Status */}
      <div className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
        <h3 className="font-extrabold text-sm text-[#1B263B]">Status Invoice & Pembayaran Anda ({snapshot.invoices.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#B8D4E3]/60 text-[#4A647D]">
                <th className="py-2 pr-3">No. Invoice</th>
                <th className="py-2 px-3">3-Way Match</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Net Payable</th>
                <th className="py-2 pl-3 text-right">Sudah Dibayar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8F1F8]">
              {snapshot.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2.5 pr-3 font-mono font-bold text-[#2D5A88]">{inv.invoice_number}</td>
                  <td className="py-2.5 px-3 uppercase font-bold text-[10px]">{inv.match_status}</td>
                  <td className="py-2.5 px-3 uppercase font-extrabold text-[10px]">{inv.status}</td>
                  <td className="py-2.5 px-3 text-right font-bold tabular-nums">{formatIDR(Number(inv.net_payable))}</td>
                  <td className="py-2.5 pl-3 text-right font-extrabold tabular-nums text-[#2D5A88]">
                    {formatIDR(Number(inv.paid_amount))}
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
