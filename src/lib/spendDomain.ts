export type SpendRole = 'requester' | 'approver' | 'purchasing' | 'finance' | 'auditor' | 'vendor';
export type PphType = 'NONE' | 'PPH23_2' | 'PPH4_2_10' | 'PPH21_2_5';

export const PPH_RATES: Record<PphType, { label: string; rate: number }> = {
  NONE: { label: 'Tanpa PPh', rate: 0 },
  PPH23_2: { label: 'PPh Pasal 23 — Jasa (2%)', rate: 0.02 },
  PPH4_2_10: { label: 'PPh Pasal 4(2) — Sewa (10%)', rate: 0.1 },
  PPH21_2_5: { label: 'PPh Pasal 21 — Tenaga Ahli (2,5%)', rate: 0.025 },
};

export interface InvoiceTaxResult {
  subtotal: number;
  ppnRate: number;
  ppnAmount: number;
  pphType: PphType;
  pphAmount: number;
  grossAmount: number;
  netPayable: number;
}

/**
 * Standar Perhitungan Pajak Pembelian Perusahaan / HORECA Indonesia:
 * - PPN Masukan = Subtotal * (ppnRate / 100) [default 11%]
 * - Gross Invoice = Subtotal + PPN Masukan
 * - Potongan PPh (23 / 4(2) / 21) = Subtotal * tarif PPh
 * - Net Payable ke Vendor = Gross Invoice - Potongan PPh
 */
export function computeIndonesianInvoiceTax(params: {
  subtotal: number;
  ppnRate?: number;
  pphType?: PphType;
}): InvoiceTaxResult {
  const subtotal = Math.max(0, Math.round(Number(params.subtotal) || 0));
  const ppnRate = Math.min(15, Math.max(0, Number(params.ppnRate ?? 11)));
  const pphType: PphType = params.pphType ?? 'NONE';
  const pphRate = PPH_RATES[pphType]?.rate ?? 0;

  const ppnAmount = Math.round((subtotal * ppnRate) / 100);
  const pphAmount = Math.round(subtotal * pphRate);
  const grossAmount = subtotal + ppnAmount;
  const netPayable = Math.max(0, grossAmount - pphAmount);

  return {
    subtotal,
    ppnRate,
    ppnAmount,
    pphType,
    pphAmount,
    grossAmount,
    netPayable,
  };
}

export interface BudgetMetrics {
  effectiveBudget: number;
  openCommitments: number;
  availableAmount: number;
  utilizationPct: number;
  isOverBudget: boolean;
}

/**
 * Formula Wajib HOne Spend (Anti Double-Counting):
 * Available = Approved + Adjustments - Actual Spent - (PR Reserved + PO Committed)
 */
export function computeBudgetAvailability(params: {
  approvedAmount: number;
  adjustmentAmount: number;
  prReservedAmount: number;
  poCommittedAmount: number;
  actualSpentAmount: number;
}): BudgetMetrics {
  const effectiveBudget = Math.round(params.approvedAmount + params.adjustmentAmount);
  const openCommitments = Math.max(0, Math.round(params.prReservedAmount + params.poCommittedAmount));
  const actualSpent = Math.max(0, Math.round(params.actualSpentAmount));
  const availableAmount = effectiveBudget - actualSpent - openCommitments;
  const utilizationPct =
    effectiveBudget > 0 ? Math.min(999, Math.round(((actualSpent + openCommitments) / effectiveBudget) * 100)) : 0;

  return {
    effectiveBudget,
    openCommitments,
    availableAmount,
    utilizationPct,
    isOverBudget: availableAmount < 0,
  };
}

export interface MatchEvaluation {
  matchType: '2-way' | '3-way';
  matchStatus: 'matched' | 'price_variance' | 'qty_variance' | 'missing_receipt';
  varianceAmount: number;
}

/**
 * 2-Way & 3-Way Matching Engine (PO + Goods Receipt/Service Entry + Vendor Invoice)
 */
export function evaluateInvoiceMatch(params: {
  poSubtotal: number;
  receivedValue: number | null;
  invoiceSubtotal: number;
  requireThreeWay?: boolean;
}): MatchEvaluation {
  const requireThreeWay = params.requireThreeWay ?? true;
  const poSub = Math.round(params.poSubtotal);
  const invSub = Math.round(params.invoiceSubtotal);
  const tolerance = Math.max(1000, Math.round(poSub * 0.005));

  if (requireThreeWay && (params.receivedValue === null || params.receivedValue <= 0)) {
    return {
      matchType: '3-way',
      matchStatus: 'missing_receipt',
      varianceAmount: invSub,
    };
  }

  const refValue = requireThreeWay && params.receivedValue !== null ? Math.round(params.receivedValue) : poSub;
  const variance = invSub - refValue;

  if (Math.abs(variance) <= tolerance) {
    return {
      matchType: requireThreeWay ? '3-way' : '2-way',
      matchStatus: 'matched',
      varianceAmount: variance,
    };
  }

  if (requireThreeWay && params.receivedValue !== null && Math.round(params.receivedValue) < poSub && invSub > Math.round(params.receivedValue)) {
    return {
      matchType: '3-way',
      matchStatus: 'qty_variance',
      varianceAmount: variance,
    };
  }

  return {
    matchType: requireThreeWay ? '3-way' : '2-way',
    matchStatus: 'price_variance',
    varianceAmount: variance,
  };
}

/**
 * Segregation of Duties (SoD) Policy Guard
 */
export function checkSoDAction(params: {
  actorId: string;
  actorRole: SpendRole;
  actorVendorId?: string | null;
  action: 'pr.approve' | 'po.issue' | 'invoice.approve' | 'payment.confirm' | 'vendor.access';
  targetRequesterId?: string;
  targetVendorId?: string;
}): { allowed: boolean; reason?: string } {
  if (params.actorRole === 'auditor') {
    return { allowed: false, reason: 'Auditor hanya memiliki izin baca (Read-Only).' };
  }

  if (params.action === 'pr.approve') {
    if (params.actorRole !== 'approver' && params.actorRole !== 'finance') {
      return { allowed: false, reason: 'Hanya Approver / GM yang berwenang menyetujui PR.' };
    }
    if (params.targetRequesterId && params.actorId === params.targetRequesterId) {
      return {
        allowed: false,
        reason: 'Pelanggaran Segregation of Duties (SoD): Pemohon tidak boleh menyetujui PR miliknya sendiri.',
      };
    }
    return { allowed: true };
  }

  if (params.action === 'vendor.access' && params.actorRole === 'vendor') {
    if (!params.actorVendorId || params.actorVendorId !== params.targetVendorId) {
      return {
        allowed: false,
        reason: 'Isolasi Vendor: Anda tidak dapat mengakses data milik vendor lain.',
      };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

export function maskBankAccount(accountNumber: string): string {
  const digits = String(accountNumber || '').replace(/[^0-9A-Za-z]/g, '');
  if (digits.length <= 4) return '****';
  return `****${digits.slice(-4)}`;
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function csvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return '\uFEFF' + lines.join('\r\n');
}

export function formatIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
