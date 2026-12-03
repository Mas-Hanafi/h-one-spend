-- HOne Spend — Initial Core Schema
-- PostgreSQL 15+
-- Baseline migration for a tenant-aware modular monolith.
-- Apply through a migration runner; do not execute ad hoc in production.

BEGIN;

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$;

-- -----------------------------------------------------------------------------
-- Platform identity and tenancy
-- -----------------------------------------------------------------------------

CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  deployment_mode text NOT NULL DEFAULT 'self_hosted'
    CHECK (deployment_mode IN ('saas', 'self_hosted')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'closed')),
  default_currency char(3) NOT NULL DEFAULT 'IDR',
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- User identity is global to an application installation. Memberships and
-- business access are always tenant-scoped.
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  email_normalized text GENERATED ALWAYS AS (lower(email)) STORED,
  full_name text NOT NULL,
  password_hash text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'disabled')),
  email_verified_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email_normalized)
);

CREATE TABLE tenant_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  membership_type text NOT NULL DEFAULT 'internal'
    CHECK (membership_type IN ('internal', 'vendor', 'platform_support')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, id)
);

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  base_currency char(3) NOT NULL DEFAULT 'IDR',
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE legal_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  code text NOT NULL,
  legal_name text NOT NULL,
  registration_number text,
  tax_identifier text,
  functional_currency char(3) NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid,
  code text NOT NULL,
  name text NOT NULL,
  property_type text NOT NULL,
  address jsonb NOT NULL DEFAULT '{}'::jsonb,
  timezone text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  property_id uuid,
  code text NOT NULL,
  name text NOT NULL,
  parent_department_id uuid,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, property_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, parent_department_id)
    REFERENCES departments (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE cost_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  property_id uuid,
  department_id uuid,
  code text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE document_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  document_type text NOT NULL,
  prefix text NOT NULL,
  next_number bigint NOT NULL DEFAULT 1 CHECK (next_number > 0),
  padding integer NOT NULL DEFAULT 5 CHECK (padding BETWEEN 1 AND 12),
  reset_period text NOT NULL DEFAULT 'never'
    CHECK (reset_period IN ('never', 'yearly', 'monthly')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, document_type),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE item_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  parent_category_id uuid,
  code text NOT NULL,
  name text NOT NULL,
  category_type text NOT NULL DEFAULT 'both'
    CHECK (category_type IN ('goods', 'service', 'both')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  UNIQUE (tenant_id, organization_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, parent_category_id)
    REFERENCES item_categories (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE units_of_measure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  dimension text,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE tax_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  tax_type text NOT NULL,
  rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  calculation_method text NOT NULL DEFAULT 'percentage'
    CHECK (calculation_method IN ('percentage', 'fixed')),
  recoverable boolean NOT NULL DEFAULT false,
  effective_from date,
  effective_to date,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  UNIQUE (tenant_id, organization_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);

-- -----------------------------------------------------------------------------
-- Roles and permissions
-- -----------------------------------------------------------------------------

CREATE TABLE permissions (
  permission_key text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  is_system_role boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE role_permissions (
  tenant_id uuid NOT NULL,
  role_id uuid NOT NULL,
  permission_key text NOT NULL REFERENCES permissions(permission_key) ON DELETE RESTRICT,
  PRIMARY KEY (tenant_id, role_id, permission_key),
  FOREIGN KEY (tenant_id, role_id)
    REFERENCES roles (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')) ,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, user_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, user_id)
    REFERENCES tenant_memberships (tenant_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE tenant_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid,
  email text NOT NULL,
  email_normalized text GENERATED ALWAYS AS (lower(email)) STORED,
  membership_type text NOT NULL DEFAULT 'internal'
    CHECK (membership_type IN ('internal', 'vendor')) ,
  role_id uuid,
  token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')) ,
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  accepted_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, token_hash),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, role_id)
    REFERENCES roles (tenant_id, id) ON DELETE RESTRICT
);

-- scope_id is polymorphic by scope_type. The authorization service must validate
-- that the referenced scope belongs to the same tenant before assigning it.
CREATE TABLE role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL,
  scope_type text NOT NULL DEFAULT 'tenant'
    CHECK (scope_type IN ('tenant', 'organization', 'property', 'department', 'cost_center', 'vendor')),
  scope_id uuid,
  assigned_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, role_id)
    REFERENCES roles (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, user_id)
    REFERENCES tenant_memberships (tenant_id, user_id) ON DELETE RESTRICT,
  CHECK ((scope_type = 'tenant' AND scope_id IS NULL) OR (scope_type <> 'tenant' AND scope_id IS NOT NULL))
);

-- -----------------------------------------------------------------------------
-- Vendor ecosystem
-- -----------------------------------------------------------------------------

CREATE TABLE vendor_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_code text NOT NULL,
  legal_name text NOT NULL,
  display_name text NOT NULL,
  registration_number text,
  tax_identifier text,
  country_code char(2),
  website text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'suspended', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vendor_code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE vendor_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_account_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  vendor_role text NOT NULL DEFAULT 'staff'
    CHECK (vendor_role IN ('owner', 'admin', 'finance', 'sales', 'staff')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vendor_account_id, user_id),
  FOREIGN KEY (tenant_id, vendor_account_id)
    REFERENCES vendor_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, user_id)
    REFERENCES tenant_memberships (tenant_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE organization_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  vendor_account_id uuid NOT NULL,
  vendor_status text NOT NULL DEFAULT 'pending'
    CHECK (vendor_status IN ('pending', 'under_review', 'approved', 'conditional', 'rejected', 'suspended', 'inactive')),
  risk_level text NOT NULL DEFAULT 'unassessed'
    CHECK (risk_level IN ('unassessed', 'low', 'medium', 'high')),
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, vendor_account_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, vendor_account_id)
    REFERENCES vendor_accounts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE vendor_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_vendor_id uuid NOT NULL,
  contact_name text NOT NULL,
  email text,
  phone text,
  contact_type text NOT NULL DEFAULT 'general',
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE vendor_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_account_id uuid NOT NULL,
  organization_vendor_id uuid,
  document_type text NOT NULL,
  document_name text NOT NULL,
  storage_key text NOT NULL,
  issued_at date,
  expires_at date,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'verified', 'rejected', 'expired')),
  verified_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, vendor_account_id)
    REFERENCES vendor_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE vendor_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vendor_account_id uuid NOT NULL,
  bank_name text NOT NULL,
  account_name text NOT NULL,
  encrypted_account_number text NOT NULL,
  account_number_last4 char(4),
  currency char(3) NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'blocked', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, vendor_account_id)
    REFERENCES vendor_accounts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE vendor_bank_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_vendor_id uuid NOT NULL,
  bank_account_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'rejected', 'reverification_required')),
  verified_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  verification_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_vendor_id, bank_account_id),
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bank_account_id)
    REFERENCES vendor_bank_accounts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE vendor_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_vendor_id uuid NOT NULL,
  evaluation_period_start date NOT NULL,
  evaluation_period_end date NOT NULL,
  score numeric(8,3) NOT NULL CHECK (score >= 0),
  evaluation_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  comments text,
  evaluated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (evaluation_period_end >= evaluation_period_start),
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- Approval workflow and reusable business controls
-- -----------------------------------------------------------------------------

CREATE TABLE approval_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  property_id uuid,
  document_type text NOT NULL,
  name text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE approval_policy_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  approval_policy_id uuid NOT NULL,
  step_number integer NOT NULL CHECK (step_number > 0),
  approver_type text NOT NULL
    CHECK (approver_type IN ('user', 'role', 'department_head', 'property_manager', 'cost_center_owner')),
  approver_role_id uuid,
  approver_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  approval_mode text NOT NULL DEFAULT 'any'
    CHECK (approval_mode IN ('any', 'all', 'minimum_count')),
  minimum_approvals integer NOT NULL DEFAULT 1 CHECK (minimum_approvals > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, approval_policy_id, step_number),
  FOREIGN KEY (tenant_id, approval_policy_id)
    REFERENCES approval_policies (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, approver_role_id)
    REFERENCES roles (tenant_id, id) ON DELETE RESTRICT
);

-- document_type/document_id are polymorphic references. The workflow service
-- validates that the target document exists and belongs to the same tenant.
CREATE TABLE approval_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  document_type text NOT NULL,
  document_id uuid NOT NULL,
  policy_id uuid,
  policy_version integer,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'returned', 'cancelled')),
  submitted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, policy_id)
    REFERENCES approval_policies (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE approval_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  approval_instance_id uuid NOT NULL,
  step_number integer NOT NULL CHECK (step_number > 0),
  assigned_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  assigned_role_id uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'returned', 'skipped', 'cancelled')),
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  FOREIGN KEY (tenant_id, approval_instance_id)
    REFERENCES approval_instances (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_role_id)
    REFERENCES roles (tenant_id, id) ON DELETE RESTRICT,
  CHECK (assigned_user_id IS NOT NULL OR assigned_role_id IS NOT NULL),
  UNIQUE (tenant_id, id)
);

CREATE TABLE approval_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  approval_task_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'returned')),
  comments text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, approval_task_id)
    REFERENCES approval_tasks (tenant_id, id) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- Procurement
-- -----------------------------------------------------------------------------

CREATE TABLE purchase_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  property_id uuid,
  department_id uuid NOT NULL,
  cost_center_id uuid,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_number text NOT NULL,
  request_type text NOT NULL DEFAULT 'standard'
    CHECK (request_type IN ('standard', 'emergency', 'recurring')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'pending_approval', 'approved', 'rejected', 'returned', 'sourcing', 'partially_ordered', 'ordered', 'cancelled', 'closed')),
  currency char(3) NOT NULL DEFAULT 'IDR',
  requested_at timestamptz,
  needed_by date,
  justification text,
  estimated_subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (estimated_subtotal >= 0),
  estimated_tax numeric(20,4) NOT NULL DEFAULT 0 CHECK (estimated_tax >= 0),
  estimated_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (estimated_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, request_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cost_center_id)
    REFERENCES cost_centers (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE purchase_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  purchase_request_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  category_id uuid,
  unit_id uuid,
  item_type text NOT NULL DEFAULT 'goods' CHECK (item_type IN ('goods', 'service')),
  item_name text NOT NULL,
  description text,
  quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
  estimated_unit_price numeric(20,4) NOT NULL DEFAULT 0 CHECK (estimated_unit_price >= 0),
  estimated_line_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (estimated_line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, purchase_request_id, line_number),
  FOREIGN KEY (tenant_id, purchase_request_id)
    REFERENCES purchase_requests (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, category_id)
    REFERENCES item_categories (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id)
    REFERENCES units_of_measure (tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);

CREATE TABLE rfqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  property_id uuid,
  purchase_request_id uuid,
  rfq_number text NOT NULL,
  title text NOT NULL,
  description text,
  currency char(3) NOT NULL DEFAULT 'IDR',
  published_at timestamptz,
  submission_deadline timestamptz,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'closed', 'under_evaluation', 'awarded', 'cancelled')),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, rfq_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, purchase_request_id)
    REFERENCES purchase_requests (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE rfq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfq_id uuid NOT NULL,
  purchase_request_item_id uuid,
  line_number integer NOT NULL CHECK (line_number > 0),
  item_name text NOT NULL,
  specification text,
  quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
  unit_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, rfq_id, line_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, rfq_id)
    REFERENCES rfqs (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, purchase_request_item_id)
    REFERENCES purchase_request_items (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id)
    REFERENCES units_of_measure (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE rfq_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfq_id uuid NOT NULL,
  organization_vendor_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'viewed', 'accepted', 'declined', 'submitted', 'withdrawn')),
  invited_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE (tenant_id, rfq_id, organization_vendor_id),
  FOREIGN KEY (tenant_id, rfq_id)
    REFERENCES rfqs (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  rfq_id uuid NOT NULL,
  organization_vendor_id uuid NOT NULL,
  quotation_number text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  currency char(3) NOT NULL DEFAULT 'IDR',
  valid_until date,
  subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  shipping_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (shipping_total >= 0),
  grand_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  payment_terms text,
  delivery_terms text,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('draft', 'submitted', 'revised', 'withdrawn', 'accepted', 'rejected', 'expired')),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, rfq_id, organization_vendor_id, quotation_number, version),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, rfq_id)
    REFERENCES rfqs (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE quotation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  quotation_id uuid NOT NULL,
  rfq_item_id uuid,
  line_number integer NOT NULL CHECK (line_number > 0),
  description text NOT NULL,
  quantity numeric(20,6) NOT NULL CHECK (quantity > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price >= 0),
  tax_code_id uuid,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_total numeric(20,4) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, quotation_id, line_number),
  FOREIGN KEY (tenant_id, quotation_id)
    REFERENCES quotations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, rfq_item_id)
    REFERENCES rfq_items (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_code_id)
    REFERENCES tax_codes (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE quotation_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  quotation_id uuid NOT NULL,
  evaluator_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  price_score numeric(8,3),
  quality_score numeric(8,3),
  delivery_score numeric(8,3),
  compliance_score numeric(8,3),
  total_score numeric(8,3),
  recommendation text,
  evaluation_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, quotation_id)
    REFERENCES quotations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  property_id uuid,
  vendor_relationship_id uuid NOT NULL,
  source_purchase_request_id uuid,
  source_quotation_id uuid,
  po_number text NOT NULL,
  revision_number integer NOT NULL DEFAULT 0 CHECK (revision_number >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'issued', 'acknowledged', 'partially_received', 'partially_invoiced', 'completed', 'closed', 'cancelled')),
  currency char(3) NOT NULL DEFAULT 'IDR',
  order_date date,
  expected_delivery_date date,
  payment_terms text,
  delivery_terms text,
  subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  tax_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  shipping_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (shipping_total >= 0),
  grand_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  issued_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, po_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, vendor_relationship_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_purchase_request_id)
    REFERENCES purchase_requests (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_quotation_id)
    REFERENCES quotations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE purchase_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  source_request_item_id uuid,
  line_number integer NOT NULL CHECK (line_number > 0),
  item_type text NOT NULL DEFAULT 'goods' CHECK (item_type IN ('goods', 'service')),
  description text NOT NULL,
  quantity_ordered numeric(20,6) NOT NULL CHECK (quantity_ordered > 0),
  unit_id uuid,
  unit_price numeric(20,4) NOT NULL CHECK (unit_price >= 0),
  discount_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  tax_code_id uuid,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_total numeric(20,4) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, purchase_order_id, line_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, purchase_order_id)
    REFERENCES purchase_orders (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_request_item_id)
    REFERENCES purchase_request_items (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id)
    REFERENCES units_of_measure (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_code_id)
    REFERENCES tax_codes (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE purchase_order_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number > 0),
  reason text NOT NULL,
  before_snapshot jsonb NOT NULL,
  after_snapshot jsonb NOT NULL,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, purchase_order_id, revision_number),
  FOREIGN KEY (tenant_id, purchase_order_id)
    REFERENCES purchase_orders (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  receipt_number text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'confirmed', 'rejected', 'cancelled')),
  delivery_note_number text,
  notes text,
  UNIQUE (tenant_id, receipt_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, purchase_order_id)
    REFERENCES purchase_orders (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE goods_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  goods_receipt_id uuid NOT NULL,
  purchase_order_item_id uuid NOT NULL,
  quantity_received numeric(20,6) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  quantity_rejected numeric(20,6) NOT NULL DEFAULT 0 CHECK (quantity_rejected >= 0),
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, goods_receipt_id)
    REFERENCES goods_receipts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, purchase_order_item_id)
    REFERENCES purchase_order_items (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE service_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  service_entry_number text NOT NULL,
  service_period_start date,
  service_period_end date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'accepted', 'rejected', 'cancelled')),
  submitted_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  verified_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, service_entry_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, purchase_order_id)
    REFERENCES purchase_orders (tenant_id, id) ON DELETE RESTRICT,
  CHECK (service_period_end IS NULL OR service_period_start IS NULL OR service_period_end >= service_period_start)
);

CREATE TABLE service_entry_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  service_entry_id uuid NOT NULL,
  purchase_order_item_id uuid NOT NULL,
  accepted_quantity numeric(20,6) NOT NULL DEFAULT 0 CHECK (accepted_quantity >= 0),
  accepted_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (accepted_amount >= 0),
  description text,
  FOREIGN KEY (tenant_id, service_entry_id)
    REFERENCES service_entries (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, purchase_order_item_id)
    REFERENCES purchase_order_items (tenant_id, id) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- Budget, expenses, invoices and payments
-- -----------------------------------------------------------------------------

CREATE TABLE budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid,
  property_id uuid,
  budget_code text NOT NULL,
  name text NOT NULL,
  fiscal_year integer NOT NULL,
  currency char(3) NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'active', 'closed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, budget_code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  budget_id uuid NOT NULL,
  department_id uuid,
  cost_center_id uuid,
  category_id uuid,
  period_start date NOT NULL,
  period_end date NOT NULL,
  allocated_amount numeric(20,4) NOT NULL CHECK (allocated_amount >= 0),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, budget_id)
    REFERENCES budgets (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cost_center_id)
    REFERENCES cost_centers (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, category_id)
    REFERENCES item_categories (tenant_id, id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start)
);

CREATE TABLE budget_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  budget_line_id uuid NOT NULL,
  adjustment_number text NOT NULL,
  amount numeric(20,4) NOT NULL CHECK (amount <> 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'posted', 'cancelled')),
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, adjustment_number),
  FOREIGN KEY (tenant_id, budget_line_id)
    REFERENCES budget_lines (tenant_id, id) ON DELETE RESTRICT
);

-- source_type/source_id refer to PR, PO, expense, or other commitment source.
-- The finance service owns idempotency and lifecycle transitions.
CREATE TABLE budget_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  budget_line_id uuid NOT NULL,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  reserved_amount numeric(20,4) NOT NULL CHECK (reserved_amount >= 0),
  consumed_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (consumed_amount >= 0),
  released_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (released_amount >= 0),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'partially_consumed', 'consumed', 'released', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_type, source_id, budget_line_id),
  FOREIGN KEY (tenant_id, budget_line_id)
    REFERENCES budget_lines (tenant_id, id) ON DELETE RESTRICT,
  CHECK (consumed_amount + released_amount <= reserved_amount)
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  property_id uuid,
  department_id uuid,
  cost_center_id uuid,
  expense_number text NOT NULL,
  expense_date date NOT NULL,
  description text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'IDR',
  subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  total_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'pending_approval', 'approved', 'rejected', 'posted', 'cancelled')),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, expense_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cost_center_id)
    REFERENCES cost_centers (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE expense_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  expense_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  description text NOT NULL,
  category_id uuid,
  tax_code_id uuid,
  amount numeric(20,4) NOT NULL CHECK (amount >= 0),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  UNIQUE (tenant_id, expense_id, line_number),
  FOREIGN KEY (tenant_id, expense_id)
    REFERENCES expenses (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, category_id)
    REFERENCES item_categories (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_code_id)
    REFERENCES tax_codes (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  property_id uuid,
  organization_vendor_id uuid NOT NULL,
  invoice_number text NOT NULL,
  invoice_date date NOT NULL,
  received_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  currency char(3) NOT NULL DEFAULT 'IDR',
  subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  withholding_total numeric(20,4) NOT NULL DEFAULT 0 CHECK (withholding_total >= 0),
  total_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('draft', 'submitted', 'under_review', 'exception', 'pending_approval', 'approved', 'partially_paid', 'paid', 'disputed', 'rejected', 'voided')),
  vendor_invoice_storage_key text,
  submitted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, legal_entity_id, organization_vendor_id, invoice_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT,
  CHECK (due_date IS NULL OR due_date >= invoice_date)
);

CREATE TABLE invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  purchase_order_item_id uuid,
  line_number integer NOT NULL CHECK (line_number > 0),
  description text NOT NULL,
  quantity numeric(20,6) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price >= 0),
  tax_code_id uuid,
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  withholding_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (withholding_amount >= 0),
  line_total numeric(20,4) NOT NULL CHECK (line_total >= 0),
  UNIQUE (tenant_id, invoice_id, line_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id)
    REFERENCES invoices (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, purchase_order_item_id)
    REFERENCES purchase_order_items (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_code_id)
    REFERENCES tax_codes (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE invoice_match_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  invoice_item_id uuid NOT NULL,
  match_type text NOT NULL CHECK (match_type IN ('purchase_order_item', 'goods_receipt_item', 'service_entry_item')),
  matched_record_id uuid NOT NULL,
  matched_quantity numeric(20,6),
  matched_amount numeric(20,4) NOT NULL CHECK (matched_amount >= 0),
  match_status text NOT NULL DEFAULT 'matched'
    CHECK (match_status IN ('matched', 'variance', 'unmatched', 'waived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, invoice_item_id)
    REFERENCES invoice_items (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE payment_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  batch_number text NOT NULL,
  scheduled_date date NOT NULL,
  currency char(3) NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'processing', 'completed', 'failed', 'cancelled')),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, batch_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  payment_batch_id uuid,
  payment_number text NOT NULL,
  payment_date date,
  currency char(3) NOT NULL DEFAULT 'IDR',
  amount numeric(20,4) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL,
  bank_reference text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'processing', 'confirmed', 'failed', 'cancelled')),
  confirmed_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, payment_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payment_batch_id)
    REFERENCES payment_batches (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  allocated_amount numeric(20,4) NOT NULL CHECK (allocated_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, payment_id, invoice_id),
  FOREIGN KEY (tenant_id, payment_id)
    REFERENCES payments (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, invoice_id)
    REFERENCES invoices (tenant_id, id) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- Contracts and service-level agreements
-- -----------------------------------------------------------------------------

CREATE TABLE contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  legal_entity_id uuid,
  property_id uuid,
  organization_vendor_id uuid NOT NULL,
  contract_number text NOT NULL,
  title text NOT NULL,
  contract_type text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'IDR',
  contract_value numeric(20,4),
  start_date date NOT NULL,
  end_date date NOT NULL,
  renewal_type text NOT NULL DEFAULT 'manual'
    CHECK (renewal_type IN ('manual', 'automatic', 'none')),
  notice_days integer NOT NULL DEFAULT 0 CHECK (notice_days >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'active', 'expired', 'terminated', 'renewed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, organization_id, contract_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, property_id)
    REFERENCES properties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, organization_vendor_id)
    REFERENCES organization_vendors (tenant_id, id) ON DELETE RESTRICT,
  CHECK (end_date >= start_date)
);

CREATE TABLE contract_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  title text NOT NULL,
  due_date date,
  amount numeric(20,4),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'overdue', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, contract_id)
    REFERENCES contracts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE sla_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  metric_name text NOT NULL,
  target_value numeric(20,6) NOT NULL,
  unit text NOT NULL,
  measurement_frequency text NOT NULL DEFAULT 'monthly',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, contract_id)
    REFERENCES contracts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE sla_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  sla_definition_id uuid NOT NULL,
  measured_value numeric(20,6) NOT NULL,
  measured_at timestamptz NOT NULL,
  evidence_storage_key text,
  comments text,
  recorded_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, sla_definition_id)
    REFERENCES sla_definitions (tenant_id, id) ON DELETE RESTRICT
);

-- -----------------------------------------------------------------------------
-- Accounting foundation
-- -----------------------------------------------------------------------------

CREATE TABLE fiscal_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  year_number integer NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closing', 'closed')),
  UNIQUE (tenant_id, legal_entity_id, year_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  CHECK (end_date >= start_date)
);

CREATE TABLE fiscal_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  fiscal_year_id uuid NOT NULL,
  period_number integer NOT NULL CHECK (period_number > 0),
  period_name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closing', 'closed')),
  UNIQUE (tenant_id, fiscal_year_id, period_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, fiscal_year_id)
    REFERENCES fiscal_years (tenant_id, id) ON DELETE RESTRICT,
  CHECK (end_date >= start_date)
);

CREATE TABLE chart_of_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  account_code text NOT NULL,
  account_name text NOT NULL,
  account_type text NOT NULL
    CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_balance text NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  parent_account_id uuid,
  is_control_account boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, legal_entity_id, account_code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, parent_account_id)
    REFERENCES chart_of_accounts (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE account_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  mapping_type text NOT NULL,
  source_code text NOT NULL,
  account_id uuid NOT NULL,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, legal_entity_id, mapping_type, source_code, effective_from),
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id)
    REFERENCES chart_of_accounts (tenant_id, id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  legal_entity_id uuid NOT NULL,
  fiscal_period_id uuid NOT NULL,
  journal_number text NOT NULL,
  posting_date date NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'posted', 'reversed')),
  source_type text,
  source_id uuid,
  reversal_of_id uuid,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  posted_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, legal_entity_id, journal_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, legal_entity_id)
    REFERENCES legal_entities (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, fiscal_period_id)
    REFERENCES fiscal_periods (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reversal_of_id)
    REFERENCES journal_entries (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  journal_entry_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  account_id uuid NOT NULL,
  description text,
  cost_center_id uuid,
  debit numeric(20,4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20,4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  transaction_currency char(3),
  transaction_amount numeric(20,4),
  exchange_rate numeric(20,10),
  UNIQUE (tenant_id, journal_entry_id, line_number),
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES journal_entries (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id)
    REFERENCES chart_of_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cost_center_id)
    REFERENCES cost_centers (tenant_id, id) ON DELETE RESTRICT,
  CHECK (NOT (debit > 0 AND credit > 0)),
  CHECK ((transaction_currency IS NULL AND transaction_amount IS NULL) OR
         (transaction_currency IS NOT NULL AND transaction_amount IS NOT NULL AND transaction_amount >= 0))
);

-- Enforce balanced posted journals at transaction commit. The application must
-- also validate before posting and must use one transaction for status + lines.
CREATE OR REPLACE FUNCTION app.assert_posted_journal_balanced()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_id uuid;
  v_status text;
  v_line_count bigint;
  v_debit numeric(20,4);
  v_credit numeric(20,4);
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    v_entry_id := COALESCE(NEW.id, OLD.id);
  ELSE
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  END IF;

  SELECT status INTO v_status
  FROM journal_entries
  WHERE id = v_entry_id;

  IF v_status = 'posted' THEN
    SELECT count(*), COALESCE(sum(debit), 0), COALESCE(sum(credit), 0)
      INTO v_line_count, v_debit, v_credit
    FROM journal_lines
    WHERE journal_entry_id = v_entry_id;

    IF v_line_count < 2 OR v_debit <> v_credit THEN
      RAISE EXCEPTION 'Posted journal % is not balanced (lines %, debit %, credit %)',
        v_entry_id, v_line_count, v_debit, v_credit;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_lines_balance_check
AFTER INSERT OR UPDATE OR DELETE ON journal_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.assert_posted_journal_balanced();

CREATE CONSTRAINT TRIGGER journal_entry_balance_check
AFTER INSERT OR UPDATE ON journal_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.assert_posted_journal_balanced();

-- Posted journals and their lines are immutable. Corrections are new reversal
-- journals linked through reversal_of_id; the original posted record remains intact.
CREATE OR REPLACE FUNCTION app.prevent_posted_journal_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_id uuid;
  v_status text;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'posted' THEN
      RAISE EXCEPTION 'Posted journal % is immutable; create a reversal journal', OLD.id;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_entry_id := NEW.journal_entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    v_entry_id := OLD.journal_entry_id;
  ELSE
    v_entry_id := OLD.journal_entry_id;
    SELECT status INTO v_status FROM journal_entries WHERE id = v_entry_id;
    IF v_status = 'posted' THEN
      RAISE EXCEPTION 'Lines of posted journal % are immutable', v_entry_id;
    END IF;
    v_entry_id := NEW.journal_entry_id;
  END IF;

  SELECT status INTO v_status FROM journal_entries WHERE id = v_entry_id;
  IF v_status = 'posted' THEN
    RAISE EXCEPTION 'Lines of posted journal % are immutable', v_entry_id;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

CREATE TRIGGER journal_entries_immutable
BEFORE UPDATE OR DELETE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_journal_mutation();

CREATE TRIGGER journal_lines_immutable
BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
FOR EACH ROW EXECUTE FUNCTION app.prevent_posted_journal_mutation();

-- -----------------------------------------------------------------------------
-- Files, messaging, audit, notifications and integration primitives
-- -----------------------------------------------------------------------------

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  uploaded_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  storage_provider text NOT NULL,
  storage_key text NOT NULL,
  original_filename text NOT NULL,
  content_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes >= 0),
  checksum_sha256 text,
  classification text NOT NULL DEFAULT 'internal'
    CHECK (classification IN ('public', 'internal', 'confidential', 'restricted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, storage_provider, storage_key)
);

CREATE TABLE attachment_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  attachment_id uuid NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, attachment_id)
    REFERENCES attachments (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  organization_id uuid,
  property_id uuid,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  ip_address inet,
  user_agent text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  channel text NOT NULL DEFAULT 'in_app'
    CHECK (channel IN ('in_app', 'email', 'webhook')),
  notification_type text NOT NULL,
  title text NOT NULL,
  body text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE message_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  subject text NOT NULL,
  related_entity_type text,
  related_entity_id uuid,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, thread_id)
    REFERENCES message_threads (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_type text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'published', 'failed')),
  available_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  endpoint_url text NOT NULL,
  secret_reference text NOT NULL,
  subscribed_events text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, organization_id)
    REFERENCES organizations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  webhook_endpoint_id uuid NOT NULL,
  outbox_event_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed')),
  response_code integer,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, webhook_endpoint_id)
    REFERENCES webhook_endpoints (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, outbox_event_id)
    REFERENCES outbox_events (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

-- -----------------------------------------------------------------------------
-- Supporting indexes
-- -----------------------------------------------------------------------------

CREATE INDEX idx_memberships_user ON tenant_memberships (user_id, status);
CREATE INDEX idx_org_memberships_user ON organization_memberships (tenant_id, user_id, status);
CREATE UNIQUE INDEX uq_pending_tenant_invitation_email ON tenant_invitations (tenant_id, email_normalized) WHERE status = 'pending';
CREATE INDEX idx_properties_org ON properties (tenant_id, organization_id, status);
CREATE INDEX idx_departments_property ON departments (tenant_id, property_id, status);
CREATE INDEX idx_vendor_members_user ON vendor_members (tenant_id, user_id, status);
CREATE INDEX idx_org_vendors_status ON organization_vendors (tenant_id, organization_id, vendor_status);
CREATE INDEX idx_vendor_docs_expiry ON vendor_documents (tenant_id, expires_at, verification_status);
CREATE INDEX idx_approval_tasks_assignee ON approval_tasks (tenant_id, assigned_user_id, status, due_at);
CREATE INDEX idx_approval_instances_document ON approval_instances (tenant_id, document_type, document_id);
CREATE INDEX idx_pr_status_created ON purchase_requests (tenant_id, organization_id, status, created_at DESC);
CREATE INDEX idx_rfq_deadline ON rfqs (tenant_id, status, submission_deadline);
CREATE INDEX idx_quotations_rfq ON quotations (tenant_id, rfq_id, status);
CREATE INDEX idx_po_vendor_status ON purchase_orders (tenant_id, vendor_relationship_id, status, order_date DESC);
CREATE INDEX idx_po_property_status ON purchase_orders (tenant_id, property_id, status, created_at DESC);
CREATE INDEX idx_receipts_po ON goods_receipts (tenant_id, purchase_order_id, received_at DESC);
CREATE INDEX idx_budgets_scope ON budgets (tenant_id, organization_id, property_id, fiscal_year, status);
CREATE INDEX idx_budget_reservation_source ON budget_reservations (tenant_id, source_type, source_id);
CREATE INDEX idx_invoices_due ON invoices (tenant_id, organization_id, status, due_date);
CREATE INDEX idx_invoices_vendor ON invoices (tenant_id, organization_vendor_id, invoice_date DESC);
CREATE UNIQUE INDEX uq_invoice_number_normalized
  ON invoices (tenant_id, organization_id, legal_entity_id, organization_vendor_id, lower(invoice_number));
CREATE INDEX idx_payments_status_date ON payments (tenant_id, organization_id, status, payment_date);
CREATE INDEX idx_payment_allocations_invoice ON payment_allocations (tenant_id, invoice_id);
CREATE INDEX idx_contracts_expiry ON contracts (tenant_id, organization_id, end_date, status);
CREATE INDEX idx_journals_period_status ON journal_entries (tenant_id, fiscal_period_id, status, posting_date);
CREATE INDEX idx_journal_lines_account ON journal_lines (tenant_id, account_id);
CREATE INDEX idx_audit_entity ON audit_events (tenant_id, entity_type, entity_id, occurred_at DESC);
CREATE INDEX idx_audit_actor ON audit_events (tenant_id, actor_user_id, occurred_at DESC);
CREATE INDEX idx_notifications_user_unread ON notifications (tenant_id, user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_outbox_ready ON outbox_events (status, available_at, created_at) WHERE status IN ('pending', 'failed');
CREATE INDEX idx_messages_thread ON messages (tenant_id, thread_id, created_at);

-- -----------------------------------------------------------------------------
-- Tenant row-level security
-- -----------------------------------------------------------------------------

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_self_access ON tenants
  USING (id = app.current_tenant_id())
  WITH CHECK (id = app.current_tenant_id());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY user_identity_access ON users
  USING (
    id = app.current_user_id()
    OR EXISTS (
      SELECT 1 FROM tenant_memberships tm
      WHERE tm.tenant_id = app.current_tenant_id() AND tm.user_id = users.id
    )
  )
  WITH CHECK (id = app.current_user_id());

DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'tenant_memberships', 'organization_memberships', 'tenant_invitations', 'organizations', 'legal_entities', 'properties',
    'departments', 'cost_centers', 'document_sequences', 'item_categories',
    'units_of_measure', 'tax_codes', 'roles', 'role_permissions', 'role_assignments',
    'vendor_accounts', 'vendor_members', 'organization_vendors', 'vendor_contacts',
    'vendor_documents', 'vendor_bank_accounts', 'vendor_bank_verifications',
    'vendor_evaluations', 'approval_policies', 'approval_policy_steps',
    'approval_instances', 'approval_tasks', 'approval_decisions',
    'purchase_requests', 'purchase_request_items', 'rfqs', 'rfq_items',
    'rfq_invitations', 'quotations', 'quotation_items', 'quotation_evaluations',
    'purchase_orders', 'purchase_order_items', 'purchase_order_revisions',
    'goods_receipts', 'goods_receipt_items', 'service_entries', 'service_entry_items',
    'budgets', 'budget_lines', 'budget_adjustments', 'budget_reservations',
    'expenses', 'expense_items', 'invoices', 'invoice_items', 'invoice_match_lines',
    'payment_batches', 'payments', 'payment_allocations', 'contracts',
    'contract_milestones', 'sla_definitions', 'sla_measurements', 'fiscal_years',
    'fiscal_periods', 'chart_of_accounts', 'account_mappings', 'journal_entries',
    'journal_lines', 'attachments', 'attachment_links', 'audit_events',
    'notifications', 'message_threads', 'messages', 'outbox_events',
    'webhook_endpoints', 'webhook_deliveries', 'idempotency_keys'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
      t
    );
  END LOOP;
END;
$$;

COMMIT;

-- Runtime requirements:
-- 1. Set tenant and authenticated user context inside every DB transaction using
--    SET LOCAL app.tenant_id = '<uuid>' and SET LOCAL app.user_id = '<uuid>'.
-- 2. Use a non-owner application DB role; superusers and BYPASSRLS roles bypass RLS.
-- 3. Keep migrations owned by a separate privileged migration role.
-- 4. Never trust tenant_id, vendor_id, user_id, or scope_id supplied by a browser.
-- 5. Add cross-record validations for polymorphic references in the application service.
-- 6. Add immutable audit retention, journal reversal, and payment reconciliation policies.
