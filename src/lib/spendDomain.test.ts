import { describe, expect, it } from 'vitest';
import {
  buildCsvContent,
  checkSoDAction,
  computeApAging,
  computeBudgetAvailability,
  computeIndonesianInvoiceTax,
  computeVendorPerformance,
  csvCell,
  escapeHtml,
  evaluateInvoiceMatch,
  maskBankAccount,
} from './spendDomain';
import { SPEND_DICT, tSpend } from './i18n';

describe('HOne Spend — Indonesian Tax Engine (PPN & PPh)', () => {
  it('computes PPN 11% with no withholding tax for goods', () => {
    const res = computeIndonesianInvoiceTax({ subtotal: 26_000_000, ppnRate: 11, pphType: 'NONE' });
    expect(res.ppnAmount).toBe(2_860_000);
    expect(res.pphAmount).toBe(0);
    expect(res.grossAmount).toBe(28_860_000);
    expect(res.netPayable).toBe(28_860_000);
  });

  it('computes PPN 11% and PPh Pasal 23 (2%) withholding for hospitality services', () => {
    const res = computeIndonesianInvoiceTax({ subtotal: 14_000_000, ppnRate: 11, pphType: 'PPH23_2' });
    expect(res.ppnAmount).toBe(1_540_000);
    expect(res.pphAmount).toBe(280_000);
    expect(res.grossAmount).toBe(15_540_000);
    expect(res.netPayable).toBe(15_260_000);
  });

  it('computes PPh Pasal 4(2) (10%) for property/venue lease', () => {
    const res = computeIndonesianInvoiceTax({ subtotal: 50_000_000, ppnRate: 11, pphType: 'PPH4_2_10' });
    expect(res.ppnAmount).toBe(5_500_000);
    expect(res.pphAmount).toBe(5_000_000);
    expect(res.netPayable).toBe(50_500_000);
  });
});

describe('HOne Spend — Budget Availability (Anti Double-Counting)', () => {
  it('calculates Approved + Adjustment - Actual - (PR Reserved + PO Committed)', () => {
    const b = computeBudgetAvailability({
      approvedAmount: 240_000_000,
      adjustmentAmount: 15_000_000,
      prReservedAmount: 18_500_000,
      poCommittedAmount: 26_500_000,
      actualSpentAmount: 38_500_000,
    });
    expect(b.effectiveBudget).toBe(255_000_000);
    expect(b.openCommitments).toBe(45_000_000);
    expect(b.availableAmount).toBe(171_500_000);
    expect(b.isOverBudget).toBe(false);
    expect(b.utilizationPct).toBe(33);
  });

  it('flags overbudget accurately when commitments + actual exceed effective budget', () => {
    const b = computeBudgetAvailability({
      approvedAmount: 50_000_000,
      adjustmentAmount: 0,
      prReservedAmount: 20_000_000,
      poCommittedAmount: 20_000_000,
      actualSpentAmount: 15_000_000,
    });
    expect(b.availableAmount).toBe(-5_000_000);
    expect(b.isOverBudget).toBe(true);
  });
});

describe('HOne Spend — 2-Way & 3-Way Matching Engine', () => {
  it('passes 3-way match when PO, Receipt, and Invoice align within tolerance', () => {
    const m = evaluateInvoiceMatch({
      poSubtotal: 26_000_000,
      receivedValue: 26_000_000,
      invoiceSubtotal: 26_000_500,
    });
    expect(m.matchType).toBe('3-way');
    expect(m.matchStatus).toBe('matched');
  });

  it('flags missing_receipt when no goods receipt or service entry exists', () => {
    const m = evaluateInvoiceMatch({
      poSubtotal: 10_000_000,
      receivedValue: null,
      invoiceSubtotal: 10_000_000,
    });
    expect(m.matchStatus).toBe('missing_receipt');
  });

  it('flags qty_variance when vendor bills full PO on partial receipt', () => {
    const m = evaluateInvoiceMatch({
      poSubtotal: 20_000_000,
      receivedValue: 10_000_000,
      invoiceSubtotal: 20_000_000,
    });
    expect(m.matchStatus).toBe('qty_variance');
    expect(m.varianceAmount).toBe(10_000_000);
  });

  it('flags price_variance when invoice exceeds fully received PO beyond tolerance', () => {
    const m = evaluateInvoiceMatch({
      poSubtotal: 10_000_000,
      receivedValue: 10_000_000,
      invoiceSubtotal: 11_500_000,
    });
    expect(m.matchStatus).toBe('price_variance');
    expect(m.varianceAmount).toBe(1_500_000);
  });
});

describe('HOne Spend — Segregation of Duties (SoD) & Security Controls', () => {
  it('blocks requester from approving their own PR', () => {
    const res = checkSoDAction({
      actorId: 'usr-req-01',
      actorRole: 'approver',
      action: 'pr.approve',
      targetRequesterId: 'usr-req-01',
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('Segregation of Duties');
  });

  it('blocks auditor from performing any mutating action', () => {
    const res = checkSoDAction({
      actorId: 'usr-aud-01',
      actorRole: 'auditor',
      action: 'invoice.approve',
    });
    expect(res.allowed).toBe(false);
  });

  it('enforces vendor-to-vendor data isolation', () => {
    const blocked = checkSoDAction({
      actorId: 'usr-vnd-01',
      actorRole: 'vendor',
      actorVendorId: 'vnd-roastery',
      action: 'vendor.access',
      targetVendorId: 'vnd-linen',
    });
    expect(blocked.allowed).toBe(false);

    const allowed = checkSoDAction({
      actorId: 'usr-vnd-01',
      actorRole: 'vendor',
      actorVendorId: 'vnd-roastery',
      action: 'vendor.access',
      targetVendorId: 'vnd-roastery',
    });
    expect(allowed.allowed).toBe(true);
  });

  it('masks bank account numbers and neutralizes XSS & CSV Formula Injection', () => {
    expect(maskBankAccount('1240009918821')).toBe('****8821');
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(csvCell('=SUM(A1:A5)')).toBe('"\'=SUM(A1:A5)"');
    expect(csvCell('+CMD|" /C calc"!A0')).toBe('"\'+CMD|"" /C calc""!A0"');
    const csv = buildCsvContent(['Vendor', 'Formula'], [['PT Demo', '=1+1']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"\'=1+1"');
  });
});

describe('HOne Spend — AP Aging, Vendor Performance & Bilingual i18n', () => {
  it('classifies open invoices into current, 1-30d, 31-60d, and 60+d aging buckets', () => {
    const aging = computeApAging(
      [
        { due_date: '2026-12-25', net_payable: 10_000_000, paid_amount: 0, status: 'approved' },
        { due_date: '2026-12-01', net_payable: 5_000_000, paid_amount: 1_000_000, status: 'partially_paid' },
        { due_date: '2026-11-01', net_payable: 8_000_000, paid_amount: 0, status: 'approved' },
        { due_date: '2026-09-15', net_payable: 3_000_000, paid_amount: 0, status: 'approved' },
        { due_date: '2026-10-01', net_payable: 4_000_000, paid_amount: 4_000_000, status: 'paid' },
      ],
      new Date('2026-12-17T00:00:00Z'),
    );

    expect(aging.openInvoiceCount).toBe(4);
    expect(aging.currentAmount).toBe(10_000_000);
    expect(aging.overdue1To30Amount).toBe(4_000_000);
    expect(aging.overdue31To60Amount).toBe(8_000_000);
    expect(aging.overdue60PlusAmount).toBe(3_000_000);
    expect(aging.totalOutstandingAmount).toBe(25_000_000);
  });

  it('computes vendor fulfillment rate and clean 3-way match rate accurately', () => {
    const perf = computeVendorPerformance({
      vendors: [{ id: 'v1', name: 'PT Nusantara Roastery' }],
      purchaseOrders: [
        { id: 'po1', vendor_id: 'v1' },
        { id: 'po2', vendor_id: 'v1' },
      ],
      goodsReceipts: [{ po_id: 'po1' }],
      invoices: [
        { vendor_id: 'v1', match_status: 'matched', gross_amount: 11_100_000 },
        { vendor_id: 'v1', match_status: 'price_variance', gross_amount: 2_220_000 },
      ],
    });

    expect(perf).toHaveLength(1);
    expect(perf[0].poCount).toBe(2);
    expect(perf[0].receivedPoCount).toBe(1);
    expect(perf[0].fulfillmentRatePct).toBe(50);
    expect(perf[0].cleanMatchRatePct).toBe(50);
    expect(perf[0].totalBilledAmount).toBe(13_320_000);
  });

  it('maintains identical dictionary keys between en-US and id-ID', () => {
    const enKeys = Object.keys(SPEND_DICT['en-US']).sort();
    const idKeys = Object.keys(SPEND_DICT['id-ID']).sort();
    expect(enKeys).toEqual(idKeys);
    expect(tSpend('en-US', 'login.submit')).toBe('Sign in to HOne Spend');
    expect(tSpend('id-ID', 'login.submit')).toBe('Masuk ke HOne Spend');
  });
});
