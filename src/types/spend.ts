import type { PphType, SpendRole } from '../lib/spendDomain';

export interface SpendAuthUser {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: SpendRole;
  workspace: 'internal' | 'vendor';
  propertyId: string | null;
  departmentId: string | null;
  vendorId: string | null;
}

export interface SpendProperty {
  id: string;
  code: string;
  name: string;
  legal_entity: string;
  npwp: string;
  city: string;
  property_type: string;
  status: string;
}

export interface SpendDepartment {
  id: string;
  property_id: string;
  code: string;
  name: string;
  cost_center_code: string;
}

export interface SpendVendor {
  id: string;
  code: string;
  name: string;
  category: string;
  npwp: string;
  email: string;
  phone: string;
  city: string;
  status: 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected' | 'suspended';
  bank_name: string;
  bank_holder: string;
  bank_account_masked: string;
  bank_verified: boolean;
  bank_verified_by: string | null;
  sla_score: string | number;
  contract_end_date: string | null;
}

export interface SpendBudget {
  id: string;
  property_id: string;
  department_id: string;
  fiscal_year: number;
  category: string;
  approved_amount: string | number;
  adjustment_amount: string | number;
  pr_reserved_amount: string | number;
  po_committed_amount: string | number;
  actual_spent_amount: string | number;
}

export interface PrLineItem {
  name: string;
  qty: number;
  uom: string;
  unitPrice: number;
  lineTotal: number;
}

export interface SpendPurchaseRequest {
  id: string;
  pr_number: string;
  property_id: string;
  department_id: string;
  budget_id: string | null;
  requester_user_id: string;
  requester_name: string;
  title: string;
  category: string;
  needed_date: string;
  is_emergency: boolean;
  justification: string;
  items: PrLineItem[];
  estimated_total: string | number;
  status: string;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  approval_note: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface SpendRfq {
  id: string;
  rfq_number: string;
  pr_id: string;
  property_id: string;
  title: string;
  invited_vendor_ids: string[];
  items: Array<{ name: string; qty: number; uom?: string; estPrice?: number; unitPrice?: number }>;
  deadline: string;
  status: string;
  awarded_quotation_id: string | null;
  award_reason: string | null;
  created_at: string;
}

export interface SpendQuotation {
  id: string;
  rfq_id: string;
  vendor_id: string;
  vendor_name: string;
  version: number;
  subtotal: string | number;
  shipping_fee: string | number;
  ppn_amount: string | number;
  total_amount: string | number;
  lead_time_days: number;
  payment_terms: string;
  notes: string;
  status: string;
  submitted_at: string;
}

export interface SpendPurchaseOrder {
  id: string;
  po_number: string;
  pr_id: string | null;
  rfq_id: string | null;
  quotation_id: string | null;
  property_id: string;
  department_id: string;
  budget_id: string | null;
  vendor_id: string;
  vendor_name: string;
  po_type: 'goods' | 'service';
  items: Array<{ name: string; qty: number; unitPrice: number; lineTotal: number }>;
  subtotal: string | number;
  ppn_rate: string | number;
  ppn_amount: string | number;
  total_amount: string | number;
  payment_terms: string;
  status: string;
  acknowledged_at: string | null;
  created_at: string;
}

export interface SpendGoodsReceipt {
  id: string;
  gr_number: string;
  po_id: string;
  vendor_id: string;
  receipt_type: 'goods_receipt' | 'service_entry';
  delivery_note_no: string;
  received_value: string | number;
  discrepancy_note: string;
  received_by_name: string;
  received_at: string;
}

export interface SpendInvoice {
  id: string;
  invoice_number: string;
  faktur_pajak_no: string;
  po_id: string;
  gr_id: string | null;
  property_id: string;
  vendor_id: string;
  vendor_name: string;
  invoice_date: string;
  due_date: string;
  subtotal: string | number;
  ppn_rate: string | number;
  ppn_amount: string | number;
  pph_type: PphType;
  pph_amount: string | number;
  gross_amount: string | number;
  net_payable: string | number;
  paid_amount: string | number;
  match_type: string;
  match_status: string;
  variance_amount: string | number;
  status: string;
  attachment_key: string | null;
  created_at: string;
}

export interface SpendPayment {
  id: string;
  payment_number: string;
  invoice_id: string;
  vendor_id: string;
  vendor_name: string;
  amount: string | number;
  payment_method: string;
  bank_reference: string;
  payment_date: string;
  status: string;
  created_by_name: string;
  created_at: string;
}

export interface SpendJournal {
  id: string;
  journal_number: string;
  source_type: string;
  source_id: string;
  posting_date: string;
  description: string;
  lines: Array<{ coa: string; accountName: string; debit: number; credit: number }>;
  total_debit: string | number;
  total_credit: string | number;
  status: string;
  posted_by: string;
  created_at: string;
}

export interface SpendAuditEvent {
  id: string;
  actor_user_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  occurred_at: string;
}

export interface BootstrapSnapshot {
  workspace: 'internal' | 'vendor';
  properties: SpendProperty[];
  departments: SpendDepartment[];
  vendors: SpendVendor[];
  budgets: SpendBudget[];
  purchaseRequests: SpendPurchaseRequest[];
  rfqs: SpendRfq[];
  quotations: SpendQuotation[];
  purchaseOrders: SpendPurchaseOrder[];
  goodsReceipts: SpendGoodsReceipt[];
  invoices: SpendInvoice[];
  payments: SpendPayment[];
  journals: SpendJournal[];
  auditEvents: SpendAuditEvent[];
}
