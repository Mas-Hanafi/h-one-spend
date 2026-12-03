# HOne Spend — Database ERD v1.0

The diagrams below show the logical ownership and transaction flow. The executable initial schema is in `../database/migrations/0001_initial_core.sql`.

## 1. Tenant and organization hierarchy

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_MEMBERSHIPS : has
    USERS ||--o{ TENANT_MEMBERSHIPS : joins
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERSHIPS : grants
    USERS ||--o{ ORGANIZATION_MEMBERSHIPS : joins
    TENANTS ||--o{ TENANT_INVITATIONS : issues
    TENANTS ||--o{ ORGANIZATIONS : owns
    ORGANIZATIONS ||--o{ LEGAL_ENTITIES : contains
    ORGANIZATIONS ||--o{ PROPERTIES : operates
    LEGAL_ENTITIES ||--o{ PROPERTIES : legal_owner
    PROPERTIES ||--o{ DEPARTMENTS : contains
    DEPARTMENTS ||--o{ COST_CENTERS : uses
    ORGANIZATIONS ||--o{ COST_CENTERS : defines
```

## 2. Vendor ecosystem

```mermaid
erDiagram
    TENANTS ||--o{ VENDOR_ACCOUNTS : scopes
    VENDOR_ACCOUNTS ||--o{ VENDOR_MEMBERS : has
    USERS ||--o{ VENDOR_MEMBERS : accesses
    ORGANIZATIONS ||--o{ ORGANIZATION_VENDORS : engages
    VENDOR_ACCOUNTS ||--o{ ORGANIZATION_VENDORS : participates
    ORGANIZATION_VENDORS ||--o{ VENDOR_CONTACTS : has
    VENDOR_ACCOUNTS ||--o{ VENDOR_DOCUMENTS : provides
    VENDOR_ACCOUNTS ||--o{ VENDOR_BANK_ACCOUNTS : registers
    ORGANIZATION_VENDORS ||--o{ VENDOR_BANK_VERIFICATIONS : verifies
    VENDOR_BANK_ACCOUNTS ||--o{ VENDOR_BANK_VERIFICATIONS : checked
    ORGANIZATION_VENDORS ||--o{ VENDOR_EVALUATIONS : evaluated
```

## 3. Procurement lifecycle

```mermaid
erDiagram
    PURCHASE_REQUESTS ||--|{ PURCHASE_REQUEST_ITEMS : contains
    PURCHASE_REQUESTS ||--o{ RFQS : sources
    RFQS ||--|{ RFQ_ITEMS : contains
    RFQS ||--o{ RFQ_INVITATIONS : invites
    RFQS ||--o{ QUOTATIONS : receives
    QUOTATIONS ||--|{ QUOTATION_ITEMS : contains
    QUOTATIONS ||--o{ QUOTATION_EVALUATIONS : evaluated
    PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : contains
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_REVISIONS : revised
    PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
    GOODS_RECEIPTS ||--|{ GOODS_RECEIPT_ITEMS : records
    PURCHASE_ORDERS ||--o{ SERVICE_ENTRIES : confirms
    SERVICE_ENTRIES ||--|{ SERVICE_ENTRY_ITEMS : records
```

## 4. Finance and accounting lifecycle

```mermaid
erDiagram
    BUDGETS ||--|{ BUDGET_LINES : allocates
    BUDGET_LINES ||--o{ BUDGET_ADJUSTMENTS : adjusted
    BUDGET_LINES ||--o{ BUDGET_RESERVATIONS : reserves
    EXPENSES ||--|{ EXPENSE_ITEMS : contains
    INVOICES ||--|{ INVOICE_ITEMS : contains
    INVOICE_ITEMS ||--o{ INVOICE_MATCH_LINES : matched
    PAYMENT_BATCHES ||--o{ PAYMENTS : groups
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : allocates
    INVOICES ||--o{ PAYMENT_ALLOCATIONS : settled_by
    LEGAL_ENTITIES ||--o{ FISCAL_YEARS : defines
    FISCAL_YEARS ||--|{ FISCAL_PERIODS : contains
    LEGAL_ENTITIES ||--o{ CHART_OF_ACCOUNTS : owns
    FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : receives
    JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : contains
    CHART_OF_ACCOUNTS ||--o{ JOURNAL_LINES : posts_to
```

## 5. Workflow and audit

```mermaid
erDiagram
    APPROVAL_POLICIES ||--|{ APPROVAL_POLICY_STEPS : defines
    APPROVAL_POLICIES ||--o{ APPROVAL_INSTANCES : instantiates
    APPROVAL_INSTANCES ||--|{ APPROVAL_TASKS : creates
    APPROVAL_TASKS ||--o{ APPROVAL_DECISIONS : records
    USERS ||--o{ APPROVAL_DECISIONS : decides
    USERS ||--o{ AUDIT_EVENTS : performs
    ATTACHMENTS ||--o{ ATTACHMENT_LINKS : attached
    OUTBOX_EVENTS ||--o{ WEBHOOK_DELIVERIES : dispatched
    WEBHOOK_ENDPOINTS ||--o{ WEBHOOK_DELIVERIES : receives
```

## 6. Key data-design rules

- `tenant_id` is part of the uniqueness and foreign-key boundary for tenant-owned data.
- `users` is an installation-wide identity table; all business access requires tenant membership, organization membership where applicable, and scoped assignment.
- Vendor identity is separated from `organization_vendors`, which represents qualification and business relationship with a buyer organization.
- `document_type/document_id`, `entity_type/entity_id`, and `source_type/source_id` are polymorphic references. Application services must validate the target record and tenant boundary; do not treat them as automatically protected by foreign keys.
- `NUMERIC` is used for money and quantity precision.
- `journal_entries` and `journal_lines` support double-entry accounting. Posted entries must be balanced and corrected by reversal.
- `budget_reservations` use one active reservation lifecycle per source and budget line to avoid counting PR reservations and PO commitments twice.
- Attachments are private objects; database records contain storage metadata and controlled links, not publicly accessible file URLs.

## 7. Notes on schema status

This ERD is the v1 logical baseline. The SQL migration is a strong starting schema, but it still requires follow-on migrations for detailed return-to-vendor, contract obligations, employee advances/reimbursements, full posting rules, tax reporting, FX revaluation, and production-grade workflow version snapshots. Those should be implemented as separate migrations rather than overloading the first migration.
