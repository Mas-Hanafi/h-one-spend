-- HOne Spend — Migration 0002: Operational P2P, Vendor Portal, Indonesian Tax & RLS Guards
-- Runs cleanly on top of 0001_initial_core.sql on PostgreSQL 15-18+

BEGIN;

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_tenant_id_text()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '');
$$;

-- 1. Tenants & Properties
CREATE TABLE IF NOT EXISTS spend_properties (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  legal_entity text NOT NULL,
  npwp text NOT NULL,
  city text NOT NULL,
  property_type text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS spend_departments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  property_id text NOT NULL REFERENCES spend_properties(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  cost_center_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, property_id, code)
);

-- 2. Authenticated Users (Internal Roles + External Vendor Portal Users)
CREATE TABLE IF NOT EXISTS spend_users (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('requester', 'approver', 'purchasing', 'finance', 'auditor', 'vendor')),
  workspace text NOT NULL CHECK (workspace IN ('internal', 'vendor')),
  property_id text,
  department_id text,
  vendor_id text,
  pin_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Vendor Ecosystem (Encrypted bank account, maker-checker verification)
CREATE TABLE IF NOT EXISTS spend_vendors (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  npwp text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  city text NOT NULL,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended')),
  bank_name text NOT NULL,
  bank_holder text NOT NULL,
  bank_account_masked text NOT NULL,
  bank_account_encrypted text NOT NULL,
  bank_verified boolean NOT NULL DEFAULT false,
  bank_verified_by text,
  bank_verified_at timestamptz,
  sla_score numeric(5,2) NOT NULL DEFAULT 95.00,
  contract_end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- 4. Budgets (Approved + Adjustment - Actual - Open Commitments = Available)
CREATE TABLE IF NOT EXISTS spend_budgets (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  property_id text NOT NULL REFERENCES spend_properties(id) ON DELETE RESTRICT,
  department_id text NOT NULL REFERENCES spend_departments(id) ON DELETE RESTRICT,
  fiscal_year integer NOT NULL,
  category text NOT NULL,
  approved_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (approved_amount >= 0),
  adjustment_amount numeric(20,2) NOT NULL DEFAULT 0,
  pr_reserved_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (pr_reserved_amount >= 0),
  po_committed_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (po_committed_amount >= 0),
  actual_spent_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (actual_spent_amount >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, property_id, department_id, fiscal_year, category)
);

-- 5. Purchase Requests (PR)
CREATE TABLE IF NOT EXISTS spend_purchase_requests (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  pr_number text NOT NULL,
  property_id text NOT NULL REFERENCES spend_properties(id) ON DELETE RESTRICT,
  department_id text NOT NULL REFERENCES spend_departments(id) ON DELETE RESTRICT,
  budget_id text REFERENCES spend_budgets(id) ON DELETE RESTRICT,
  requester_user_id text NOT NULL REFERENCES spend_users(id) ON DELETE RESTRICT,
  requester_name text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  needed_date date NOT NULL,
  is_emergency boolean NOT NULL DEFAULT false,
  justification text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_total numeric(20,2) NOT NULL DEFAULT 0 CHECK (estimated_total >= 0),
  currency char(3) NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'returned', 'rejected', 'sourcing', 'ordered', 'closed', 'cancelled')),
  approved_by_user_id text,
  approved_by_name text,
  approval_note text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, pr_number)
);

-- 6. RFQs & Versioned Vendor Quotations
CREATE TABLE IF NOT EXISTS spend_rfqs (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  rfq_number text NOT NULL,
  pr_id text NOT NULL REFERENCES spend_purchase_requests(id) ON DELETE RESTRICT,
  property_id text NOT NULL,
  title text NOT NULL,
  invited_vendor_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  deadline timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'published', 'closed', 'awarded', 'cancelled')),
  awarded_quotation_id text,
  award_reason text,
  created_by_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, rfq_number)
);

CREATE TABLE IF NOT EXISTS spend_quotations (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  rfq_id text NOT NULL REFERENCES spend_rfqs(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES spend_vendors(id) ON DELETE RESTRICT,
  vendor_name text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(20,2) NOT NULL DEFAULT 0,
  shipping_fee numeric(20,2) NOT NULL DEFAULT 0,
  ppn_amount numeric(20,2) NOT NULL DEFAULT 0,
  total_amount numeric(20,2) NOT NULL DEFAULT 0,
  lead_time_days integer NOT NULL DEFAULT 3,
  payment_terms text NOT NULL DEFAULT 'NET 14',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'awarded', 'not_selected')),
  submitted_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Purchase Orders (PO)
CREATE TABLE IF NOT EXISTS spend_purchase_orders (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  po_number text NOT NULL,
  pr_id text REFERENCES spend_purchase_requests(id) ON DELETE RESTRICT,
  rfq_id text REFERENCES spend_rfqs(id) ON DELETE RESTRICT,
  quotation_id text REFERENCES spend_quotations(id) ON DELETE RESTRICT,
  property_id text NOT NULL REFERENCES spend_properties(id) ON DELETE RESTRICT,
  department_id text NOT NULL REFERENCES spend_departments(id) ON DELETE RESTRICT,
  budget_id text REFERENCES spend_budgets(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES spend_vendors(id) ON DELETE RESTRICT,
  vendor_name text NOT NULL,
  po_type text NOT NULL DEFAULT 'goods' CHECK (po_type IN ('goods', 'service')),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(20,2) NOT NULL DEFAULT 0,
  ppn_rate numeric(6,2) NOT NULL DEFAULT 11.00,
  ppn_amount numeric(20,2) NOT NULL DEFAULT 0,
  total_amount numeric(20,2) NOT NULL DEFAULT 0,
  payment_terms text NOT NULL DEFAULT 'NET 14',
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('draft', 'issued', 'acknowledged', 'partially_received', 'received', 'closed', 'cancelled')),
  issued_by_user_id text NOT NULL,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, po_number)
);

-- 8. Goods Receipts / Service Entries
CREATE TABLE IF NOT EXISTS spend_goods_receipts (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  gr_number text NOT NULL,
  po_id text NOT NULL REFERENCES spend_purchase_orders(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES spend_vendors(id) ON DELETE RESTRICT,
  receipt_type text NOT NULL DEFAULT 'goods_receipt' CHECK (receipt_type IN ('goods_receipt', 'service_entry')),
  delivery_note_no text NOT NULL,
  received_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  received_value numeric(20,2) NOT NULL DEFAULT 0,
  discrepancy_note text NOT NULL DEFAULT '',
  received_by_user_id text NOT NULL,
  received_by_name text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, gr_number)
);

-- 9. Vendor Invoices & 3-Way Matching + Indonesian Tax (PPN + PPh 23 / 4(2))
CREATE TABLE IF NOT EXISTS spend_invoices (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  invoice_number text NOT NULL,
  faktur_pajak_no text NOT NULL DEFAULT '',
  po_id text NOT NULL REFERENCES spend_purchase_orders(id) ON DELETE RESTRICT,
  gr_id text REFERENCES spend_goods_receipts(id) ON DELETE RESTRICT,
  property_id text NOT NULL,
  vendor_id text NOT NULL REFERENCES spend_vendors(id) ON DELETE RESTRICT,
  vendor_name text NOT NULL,
  invoice_date date NOT NULL,
  due_date date NOT NULL,
  subtotal numeric(20,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  ppn_rate numeric(6,2) NOT NULL DEFAULT 11.00,
  ppn_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (ppn_amount >= 0),
  pph_type text NOT NULL DEFAULT 'NONE' CHECK (pph_type IN ('NONE', 'PPH23_2', 'PPH4_2_10', 'PPH21_2_5')),
  pph_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (pph_amount >= 0),
  gross_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (gross_amount >= 0),
  net_payable numeric(20,2) NOT NULL DEFAULT 0 CHECK (net_payable >= 0),
  paid_amount numeric(20,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  match_type text NOT NULL DEFAULT '3-way' CHECK (match_type IN ('2-way', '3-way')),
  match_status text NOT NULL DEFAULT 'matched' CHECK (match_status IN ('matched', 'price_variance', 'qty_variance', 'missing_receipt')),
  variance_amount numeric(20,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'exception', 'approved', 'partially_paid', 'paid', 'rejected', 'void')),
  attachment_key text,
  submitted_by_user_id text NOT NULL,
  approved_by_user_id text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_spend_invoice_vendor_norm
  ON spend_invoices (tenant_id, vendor_id, lower(invoice_number))
  WHERE status <> 'void';

-- 10. Payments & Allocations
CREATE TABLE IF NOT EXISTS spend_payments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  payment_number text NOT NULL,
  invoice_id text NOT NULL REFERENCES spend_invoices(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES spend_vendors(id) ON DELETE RESTRICT,
  vendor_name text NOT NULL,
  amount numeric(20,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'BANK_TRANSFER',
  bank_reference text NOT NULL,
  payment_date date NOT NULL,
  proof_attachment_key text,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('scheduled', 'confirmed', 'failed', 'cancelled')),
  created_by_user_id text NOT NULL,
  created_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, payment_number)
);

-- 11. Double-Entry Immutable Accounting Journals (Balanced Trigger)
CREATE TABLE IF NOT EXISTS spend_journals (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  journal_number text NOT NULL,
  source_type text NOT NULL,
  source_id text NOT NULL,
  posting_date date NOT NULL,
  description text NOT NULL,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_debit numeric(20,2) NOT NULL DEFAULT 0,
  total_credit numeric(20,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  posted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, journal_number),
  CHECK (total_debit = total_credit AND total_debit > 0)
);

CREATE OR REPLACE FUNCTION app.prevent_spend_journal_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Posted spend journal % cannot be deleted; create a reversal journal', OLD.id;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'posted' AND (
    NEW.total_debit <> OLD.total_debit OR NEW.total_credit <> OLD.total_credit OR NEW.lines <> OLD.lines
  ) THEN
    RAISE EXCEPTION 'Posted spend journal % lines/amounts are immutable', OLD.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_spend_journals_immutable ON spend_journals;
CREATE TRIGGER trg_spend_journals_immutable
BEFORE UPDATE OR DELETE ON spend_journals
FOR EACH ROW EXECUTE FUNCTION app.prevent_spend_journal_mutation();

-- 12. Attachments Metadata & Immutable Audit Trail
CREATE TABLE IF NOT EXISTS spend_attachments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  object_key text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  uploaded_by_user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS spend_audit_events (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  actor_user_id text NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  summary text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spend_pr_tenant ON spend_purchase_requests (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spend_po_tenant ON spend_purchase_orders (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spend_inv_tenant ON spend_invoices (tenant_id, due_date ASC);
CREATE INDEX IF NOT EXISTS idx_spend_audit_tenant ON spend_audit_events (tenant_id, occurred_at DESC);

-- Non-PII Realtime activity projection (queried via server-sealed tenant_id token only)
CREATE TABLE IF NOT EXISTS spend_realtime_feed (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  summary text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spend_rt_feed_tenant ON spend_realtime_feed (tenant_id, occurred_at DESC);

-- Enable & Force Tenant Row-Level Security on all spend_* operational tables
DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'spend_properties', 'spend_departments', 'spend_vendors', 'spend_budgets',
    'spend_purchase_requests', 'spend_rfqs', 'spend_quotations', 'spend_purchase_orders',
    'spend_goods_receipts', 'spend_invoices', 'spend_payments', 'spend_journals',
    'spend_attachments', 'spend_audit_events'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS spend_tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY spend_tenant_isolation ON public.%I USING (tenant_id = app.current_tenant_id_text()) WITH CHECK (tenant_id = app.current_tenant_id_text())',
      t
    );
  END LOOP;
END;
$$;

COMMIT;
