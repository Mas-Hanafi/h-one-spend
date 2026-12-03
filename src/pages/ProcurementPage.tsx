import React, { useState } from 'react';
import {
  Plus,
  CheckCircle2,
  XCircle,
  Send,
  Award,
  PackageCheck,
  AlertCircle,
  ShieldAlert,
} from 'lucide-react';
import {
  awardRfq,
  createPurchaseRequest,
  createRfq,
  decidePurchaseRequest,
  recordGoodsReceipt,
} from '../lib/apiClient';
import { formatDate, formatIDR } from '../lib/spendDomain';
import { useSpendStore } from '../store/useSpendStore';

export const ProcurementPage: React.FC = () => {
  const authUser = useSpendStore((s) => s.authUser);
  const snapshot = useSpendStore((s) => s.snapshot);
  const refreshData = useSpendStore((s) => s.refreshData);
  const showToast = useSpendStore((s) => s.showToast);

  const [tab, setTab] = useState<'pr' | 'rfq' | 'po'>('pr');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Create PR form
  const [showNewPr, setShowNewPr] = useState(false);
  const [prTitle, setPrTitle] = useState('');
  const [prPropertyId, setPrPropertyId] = useState('prop-kmg');
  const [prDeptId, setPrDeptId] = useState('dept-kmg-fnb');
  const [prCategory, setPrCategory] = useState('Food & Beverage');
  const [prNeededDate, setPrNeededDate] = useState('2026-12-20');
  const [prEmergency, setPrEmergency] = useState(false);
  const [prJustification, setPrJustification] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemQty, setItemQty] = useState('10');
  const [itemUom, setItemUom] = useState('Unit');
  const [itemPrice, setItemPrice] = useState('500000');

  // Create RFQ form
  const [rfqPrId, setRfqPrId] = useState('');
  const [rfqVendors, setRfqVendors] = useState<string[]>(['vnd-roastery', 'vnd-linen']);

  // Receive PO modal inline
  const [receivingPoId, setReceivingPoId] = useState<string | null>(null);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');

  if (!snapshot || !authUser) return null;

  const canCreatePr = ['requester', 'purchasing', 'approver'].includes(authUser.role);
  const canApprovePr = ['approver', 'finance'].includes(authUser.role);
  const canManageRfq = authUser.role === 'purchasing';
  const canReceive = ['purchasing', 'requester'].includes(authUser.role);

  const runAction = async (fn: () => Promise<unknown>, successMsg: string) => {
    setErrMsg(null);
    setBusy(true);
    try {
      await fn();
      await refreshData();
      showToast(successMsg);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Aksi gagal diproses.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      () =>
        createPurchaseRequest({
          propertyId: prPropertyId,
          departmentId: prDeptId,
          title: prTitle.trim(),
          category: prCategory,
          neededDate: prNeededDate,
          isEmergency: prEmergency,
          justification: prJustification.trim(),
          items: [
            {
              name: itemName.trim(),
              qty: Math.max(1, Number(itemQty) || 1),
              uom: itemUom.trim() || 'Unit',
              unitPrice: Math.max(0, Number(itemPrice) || 0),
            },
          ],
        }),
      'Purchase Request berhasil diajukan ke antrean Approval!'
    );
    setShowNewPr(false);
    setPrTitle('');
    setPrJustification('');
    setItemName('');
  };

  const approvedPrsForRfq = snapshot.purchaseRequests.filter(
    (p) => p.status === 'approved' || p.status === 'sourcing'
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1B263B]">Procurement Workbench (PR → RFQ → PO → GR)</h2>
          <p className="text-xs text-[#4A647D]">
            Pengajuan PR, Approval berbasis Segregation of Duties (SoD), perbandingan bid vendor, penerbitan PO & Goods Receipt.
          </p>
        </div>

        {canCreatePr && (
          <button
            type="button"
            onClick={() => setShowNewPr((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#2D5A88] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#1B263B] self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Buat Purchase Request (PR)
          </button>
        )}
      </div>

      {errMsg && (
        <div className="p-3.5 rounded-2xl bg-[#FEE2E2] border border-[#DC2626]/30 text-[#991B1B] text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}

      {/* New PR Form */}
      {showNewPr && canCreatePr && (
        <form onSubmit={handleCreatePr} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3] space-y-4 shadow-sm">
          <div className="font-extrabold text-sm text-[#1B263B]">Formulir Purchase Request Baru</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={prTitle}
              onChange={(e) => setPrTitle(e.target.value)}
              placeholder="Judul pengadaan (mis. Pengadaan Amenities Kamar VIP)"
              className="sm:col-span-2 rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-semibold text-[#1B263B]"
            />
            <select
              value={prCategory}
              onChange={(e) => setPrCategory(e.target.value)}
              className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-bold text-[#1B263B]"
            >
              <option value="Food & Beverage">Food & Beverage</option>
              <option value="Housekeeping">Housekeeping</option>
              <option value="Engineering">Engineering</option>
              <option value="General Affairs">General Affairs</option>
            </select>
            <select
              value={prPropertyId}
              onChange={(e) => setPrPropertyId(e.target.value)}
              className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-semibold text-[#1B263B]"
            >
              {snapshot.properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={prDeptId}
              onChange={(e) => setPrDeptId(e.target.value)}
              className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-semibold text-[#1B263B]"
            >
              {snapshot.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cost_center_code})
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={prNeededDate}
              onChange={(e) => setPrNeededDate(e.target.value)}
              className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-semibold text-[#1B263B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Nama item / jasa"
              className="sm:col-span-2 rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-semibold text-[#1B263B]"
            />
            <div className="flex gap-2">
              <input
                required
                type="number"
                min={1}
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                placeholder="Qty"
                className="w-20 rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs font-bold tabular-nums"
              />
              <input
                required
                value={itemUom}
                onChange={(e) => setItemUom(e.target.value)}
                placeholder="Satuan"
                className="flex-1 rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3 py-2 text-xs"
              />
            </div>
            <input
              required
              type="number"
              min={0}
              value={itemPrice}
              onChange={(e) => setItemPrice(e.target.value)}
              placeholder="Estimasi harga satuan (Rp)"
              className="rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs font-bold tabular-nums"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <input
              required
              value={prJustification}
              onChange={(e) => setPrJustification(e.target.value)}
              placeholder="Justifikasi kebutuhan operasional..."
              className="flex-1 w-full rounded-2xl border border-[#B8D4E3] bg-[#F8FBFE] px-3.5 py-2 text-xs"
            />
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#991B1B] shrink-0">
              <input
                type="checkbox"
                checked={prEmergency}
                onChange={(e) => setPrEmergency(e.target.checked)}
                className="accent-[#B91C1C]"
              />
              Emergency Procurement
            </label>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-full bg-[#1B263B] text-[#F8FBFE] text-xs font-extrabold hover:bg-[#2D5A88] cursor-pointer shrink-0"
            >
              Submit PR
            </button>
          </div>
        </form>
      )}

      {/* Sub-Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'pr', label: `Purchase Requests (${snapshot.purchaseRequests.length})` },
          { id: 'rfq', label: `RFQ & Bid Comparison (${snapshot.rfqs.length})` },
          { id: 'po', label: `Purchase Orders & Receiving (${snapshot.purchaseOrders.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-full text-xs font-bold shrink-0 cursor-pointer transition-colors ${
              tab === t.id
                ? 'bg-[#2D5A88] text-[#F8FBFE]'
                : 'bg-white border border-[#B8D4E3] text-[#1B263B] hover:bg-[#E8F1F8]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: PURCHASE REQUESTS & SOD APPROVAL */}
      {tab === 'pr' && (
        <div className="space-y-3">
          {snapshot.purchaseRequests.map((pr) => {
            const isSelf = pr.requester_user_id === authUser.id;
            return (
              <div
                key={pr.id}
                className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-extrabold text-[#2D5A88]">{pr.pr_number}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold uppercase">
                      {pr.status.replace('_', ' ')}
                    </span>
                    {pr.is_emergency && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] text-[10px] font-extrabold uppercase">
                        EMERGENCY
                      </span>
                    )}
                  </div>
                  <div className="font-extrabold text-sm text-[#1B263B]">{pr.title}</div>
                  <div className="text-xs text-[#4A647D]">
                    Pemohon: <strong>{pr.requester_name}</strong> • Kategori: {pr.category} • Butuh: {formatDate(pr.needed_date)}
                  </div>
                  <div className="text-[11px] text-[#4A647D] italic">"{pr.justification}"</div>
                  {pr.approved_by_name && (
                    <div className="text-[11px] text-[#2D5A88] font-bold">
                      Keputusan oleh {pr.approved_by_name}: {pr.approval_note || 'Disetujui'}
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2 shrink-0">
                  <div className="text-base font-extrabold text-[#1B263B] tabular-nums">
                    {formatIDR(Number(pr.estimated_total))}
                  </div>
                  {pr.status === 'pending_approval' && canApprovePr && (
                    isSelf ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-bold">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        SoD: Tidak dapat approve PR sendiri
                      </span>
                    ) : (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              () => decidePurchaseRequest(pr.id, 'approved', 'Disetujui sesuai plafon budget'),
                              `PR ${pr.pr_number} disetujui & budget direservasi!`
                            )
                          }
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-bold hover:bg-[#1B263B] cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              () => decidePurchaseRequest(pr.id, 'rejected', 'Ditunda / ditolak reviewer'),
                              `PR ${pr.pr_number} ditolak.`
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-bold hover:bg-[#FECACA] cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: RFQ & SIDE-BY-SIDE BID COMPARISON */}
      {tab === 'rfq' && (
        <div className="space-y-4">
          {canManageRfq && approvedPrsForRfq.length > 0 && (
            <div className="p-5 rounded-[28px] bg-[#E8F1F8]/70 border border-[#B8D4E3] flex flex-wrap items-center gap-3">
              <span className="text-xs font-extrabold text-[#1B263B]">Terbitkan RFQ dari PR Approved:</span>
              <select
                value={rfqPrId || approvedPrsForRfq[0]?.id || ''}
                onChange={(e) => setRfqPrId(e.target.value)}
                className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-2 text-xs font-bold text-[#1B263B]"
              >
                {approvedPrsForRfq.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.pr_number} — {p.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const targetPrId = rfqPrId || approvedPrsForRfq[0]?.id;
                  const targetPr = approvedPrsForRfq.find((p) => p.id === targetPrId);
                  if (!targetPr) return;
                  void runAction(
                    () =>
                      createRfq({
                        prId: targetPr.id,
                        title: `RFQ — ${targetPr.title}`,
                        invitedVendorIds: rfqVendors,
                        deadlineDays: 5,
                      }),
                    `RFQ untuk ${targetPr.pr_number} diterbitkan ke Portal Vendor!`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2D5A88] text-white text-xs font-extrabold hover:bg-[#1B263B] cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Publish RFQ ke {rfqVendors.length} Vendor
              </button>
              <div className="flex flex-wrap gap-1.5 w-full">
                {snapshot.vendors.map((v) => {
                  const checked = rfqVendors.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() =>
                        setRfqVendors((prev) =>
                          prev.includes(v.id) ? prev.filter((x) => x !== v.id) : [...prev, v.id]
                        )
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        checked
                          ? 'bg-[#1B263B] text-white border-[#1B263B]'
                          : 'bg-white text-[#1B263B] border-[#B8D4E3]'
                      }`}
                    >
                      {v.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {snapshot.rfqs.map((rfq) => {
            const rfqQuotes = snapshot.quotations.filter((q) => q.rfq_id === rfq.id);
            return (
              <div key={rfq.id} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-[#2D5A88]">{rfq.rfq_number}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold uppercase">
                        {rfq.status}
                      </span>
                    </div>
                    <div className="font-extrabold text-sm text-[#1B263B] mt-0.5">{rfq.title}</div>
                  </div>
                  <div className="text-xs text-[#4A647D]">
                    Deadline: <strong>{formatDate(rfq.deadline)}</strong> • {rfqQuotes.length} penawaran masuk
                  </div>
                </div>

                {rfqQuotes.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F8FBFE] border border-[#B8D4E3]/50 text-xs text-[#4A647D]">
                    Menunggu penawaran harga dari vendor melalui Portal Vendor.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {rfqQuotes.map((q) => (
                      <div
                        key={q.id}
                        className={`p-4 rounded-2xl border-2 space-y-2 ${
                          q.status === 'awarded'
                            ? 'border-[#2D5A88] bg-[#E8F1F8]/60'
                            : 'border-[#B8D4E3]/60 bg-[#F8FBFE]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-xs text-[#1B263B]">
                            {q.vendor_name} (v{q.version})
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white border border-[#B8D4E3] text-[10px] font-bold uppercase text-[#2D5A88]">
                            {q.status}
                          </span>
                        </div>
                        <div className="text-sm font-extrabold text-[#2D5A88] tabular-nums">
                          {formatIDR(Number(q.total_amount))}{' '}
                          <span className="text-[10px] font-normal text-[#4A647D]">(incl. PPN 11%)</span>
                        </div>
                        <div className="text-[11px] text-[#4A647D]">
                          Lead time: {q.lead_time_days} hari • Termin: {q.payment_terms} • {q.notes || '-'}
                        </div>
                        {rfq.status === 'published' && (canManageRfq || canApprovePr) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                () =>
                                  awardRfq(rfq.id, {
                                    quotationId: q.id,
                                    awardReason: `Terpilih berdasarkan evaluasi harga, termin ${q.payment_terms}, & lead time ${q.lead_time_days} hari`,
                                    poType: 'goods',
                                  }),
                                `Vendor ${q.vendor_name} memenangkan ${rfq.rfq_number} & PO otomatis diterbitkan!`
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2D5A88] text-white text-xs font-bold hover:bg-[#1B263B] cursor-pointer"
                          >
                            <Award className="w-3.5 h-3.5" />
                            Award & Terbitkan PO
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: PURCHASE ORDERS & GOODS RECEIPT */}
      {tab === 'po' && (
        <div className="space-y-3">
          {snapshot.purchaseOrders.map((po) => {
            const receipts = snapshot.goodsReceipts.filter((g) => g.po_id === po.id);
            return (
              <div key={po.id} className="p-5 rounded-[28px] bg-white border border-[#B8D4E3]/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-extrabold text-[#2D5A88]">{po.po_number}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#E8F1F8] text-[#1B263B] text-[10px] font-extrabold uppercase">
                        {po.status.replace('_', ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#F8FBFE] border border-[#B8D4E3] text-[10px] font-bold uppercase text-[#4A647D]">
                        {po.po_type}
                      </span>
                    </div>
                    <div className="font-extrabold text-sm text-[#1B263B] mt-0.5">{po.vendor_name}</div>
                    <div className="text-xs text-[#4A647D]">
                      Subtotal {formatIDR(Number(po.subtotal))} + PPN {formatIDR(Number(po.ppn_amount))} • Termin {po.payment_terms}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="text-base font-extrabold text-[#1B263B] tabular-nums">
                        {formatIDR(Number(po.total_amount))}
                      </div>
                      <div className="text-[10px] text-[#4A647D]">{receipts.length} penerimaan tercatat</div>
                    </div>
                    {canReceive && po.status !== 'received' && po.status !== 'closed' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReceivingPoId(receivingPoId === po.id ? null : po.id);
                          setDeliveryNote(`SJ-${po.po_number.slice(-4)}`);
                          setReceiveAmount(String(po.subtotal));
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#2D5A88] text-white text-xs font-bold hover:bg-[#1B263B] cursor-pointer"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        Catat GR / BAST
                      </button>
                    )}
                  </div>
                </div>

                {receivingPoId === po.id && (
                  <div className="p-4 rounded-2xl bg-[#E8F1F8]/70 border border-[#B8D4E3] flex flex-wrap gap-2 items-center">
                    <input
                      value={deliveryNote}
                      onChange={(e) => setDeliveryNote(e.target.value)}
                      placeholder="No. Surat Jalan / BAST"
                      className="rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-semibold"
                    />
                    <input
                      type="number"
                      value={receiveAmount}
                      onChange={(e) => setReceiveAmount(e.target.value)}
                      placeholder="Nilai diterima (Rp)"
                      className="w-40 rounded-full border border-[#B8D4E3] bg-white px-3.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await runAction(
                          () =>
                            recordGoodsReceipt(po.id, {
                              deliveryNoteNo: deliveryNote.trim(),
                              receivedValue: Number(receiveAmount) || Number(po.subtotal),
                            }),
                          `Penerimaan barang/jasa untuk ${po.po_number} berhasil dikonfirmasi!`
                        );
                        setReceivingPoId(null);
                      }}
                      className="px-4 py-1.5 rounded-full bg-[#1B263B] text-white text-xs font-bold cursor-pointer"
                    >
                      Konfirmasi Terima
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
