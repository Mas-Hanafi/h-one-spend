# HOne Spend — Technical Specification v1.0

**Product:** HOne Spend  
**Positioning:** Open-source hospitality procurement, finance operations, and vendor ecosystem platform.  
**Architecture:** Tenant-aware modular monolith; SaaS and self-hosted deployment from one codebase.  
**Status:** Engineering baseline; not yet a production security certification.

## 1. Product decisions

| Area | Decision |
|---|---|
| Deployment | Hybrid: SaaS and self-hosted |
| Finance | Hybrid: operational finance first; accounting engine as an integrated domain |
| Vendor | Ecosystem portal with onboarding, qualification, RFQ, quotation, PO, delivery, invoice, contracts, SLA, evaluation, disputes |
| Organization | Universal: single property through multi-property hospitality groups |
| Architecture | Modular monolith |
| Primary database | PostgreSQL |
| License direction | AGPL-3.0, subject to dependency/license review |

## 2. Product boundary

HOne Spend owns procurement-to-payment workflows and operational financial control. It is not intended to replace a PMS, POS, payroll, warehouse-management platform, or every function of a full ERP.

### In scope

- Organization, legal entity, property, department, cost center and user administration.
- Vendor onboarding, qualification, document and bank-account verification.
- Purchase requisitions, approval, RFQ, quotation evaluation, award and purchase orders.
- Goods receiving, partial delivery, service entry and discrepancy handling.
- Budget allocation, reservations/commitments, expenses, invoice validation, AP, payment scheduling and records.
- Contract, SLA and vendor evaluation.
- Accounting foundation with chart of accounts, journals, general ledger and periods, introduced after operational finance is stable.
- Reporting, audit, API, webhooks and integrations.

### Out of scope for initial MVP

- Full inventory/warehouse management.
- Payroll and HR.
- PMS and POS replacement.
- Direct custody or movement of customer funds.
- Automatic bank execution without a certified integration and explicit authorization.
- Tax filing/e-invoicing certification for every jurisdiction.
- Consolidated multi-currency group accounting in the first release.

## 3. Architecture principles

1. One codebase and migration history for SaaS and self-hosted.
2. Every tenant-owned business record has a tenant scope.
3. Organization, legal entity, property, department and cost center are separate concepts.
4. Vendor identity is separated from the buyer-organization/vendor relationship.
5. Business status transitions occur through domain services, not arbitrary client-side updates.
6. Approval policies are versioned; each transaction retains the policy snapshot used at submission.
7. Financial records use decimal precision and immutable posting/reversal semantics.
8. RLS is defense in depth, not a substitute for application authorization.
9. External side effects are dispatched through a transactional outbox.
10. All sensitive actions are auditable.

## 4. Suggested stack

| Layer | Baseline |
|---|---|
| Web | Next.js + TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| Database | PostgreSQL 15+ |
| ORM | Drizzle ORM |
| Validation | Zod |
| Authentication | Auth.js-compatible adapter / pluggable identity layer |
| Authorization | RBAC plus resource/context scope checks |
| API | Versioned REST `/api/v1` |
| Background work | Separate worker process; outbox-based dispatch |
| Object storage | Private S3-compatible storage |
| Tests | Vitest, database integration tests, Playwright |
| Delivery | Docker, Docker Compose, GitHub Actions |

This is a baseline, not a mandate to add every package on day one. Keep dependencies minimal and verify maintenance status and license compatibility before adoption.

## 5. Deployment model

### SaaS

- Shared application deployment.
- Tenant-aware relational schema.
- PostgreSQL RLS plus service-layer authorization.
- Tenant-level configuration and access boundaries.
- Optional dedicated database/storage for larger customers as a later deployment tier.

### Self-hosted

- Customer-managed Docker deployment.
- Customer-managed PostgreSQL and object storage.
- Same application build, database schema and migration sequence as SaaS.
- Self-hosted installation does not require a connection to the vendor's SaaS control plane for core operations.

## 6. Domain modules

### Platform and organization

Tenants, organizations, legal entities, properties, departments, cost centers, users, memberships, roles, permissions, document sequences and tenant settings.

### Vendor ecosystem

Vendor accounts, vendor members, organization-vendor relationships, contacts, documents, bank accounts, verification, qualification and evaluations.

### Procurement

Purchase requests and items, RFQs and invitations, quotations and items, evaluation, purchase orders and items, PO revisions, goods receipts, service entries and returns (return workflow can be added in a subsequent migration).

### Finance

Budgets, budget lines, adjustments, reservations, expenses, invoices, invoice items, matching records, payment batches, payments and payment allocations.

### Contract and SLA

Contracts, milestones, obligations, SLA definitions and measurements. A dedicated obligations table and vendor dispute workflow are follow-on migrations.

### Accounting

Fiscal years, fiscal periods, chart of accounts, account mappings, journal entries and lines. Posting rules and reporting views are follow-on migrations.

### Platform services

Approvals, audit events, attachments, notifications, messaging, outbox events, webhook endpoints/deliveries and idempotency keys.

## 7. Core transaction lifecycles

### Purchase request

`draft → submitted → pending_approval → approved → sourcing/ordered → closed`

Alternative states: `returned`, `rejected`, `cancelled`. A returned request can be edited and resubmitted with a new approval instance. Approval records must not be overwritten.

### RFQ and quotation

`draft → published → closed → under_evaluation → awarded`

Quotation versions are append-only after submission. A revised quotation creates a new version; submitted versions remain available for audit.

### Purchase order

`draft → pending_approval → approved → issued → acknowledged → partially_received → completed/closed`

Changes after approval create a revision/change order and trigger reapproval based on policy. Goods and service confirmation are separate fulfillment paths.

### Invoice and AP

`submitted → validation → matching → pending_approval → approved → partially_paid/paid`

Exception, disputed, rejected and voided states are available. Matching supports PO/invoice (2-way) and PO/receipt-or-service-entry/invoice (3-way).

### Payment

`draft → pending_approval → approved → processing → confirmed`

Failure, cancellation and retry must preserve the original attempt and references. Payment status is not inferred from a vendor clicking a button; it must be confirmed by authorized finance staff or a trusted integration.

### Accounting

Only balanced journals can be posted. Posted journals are immutable. Corrections use reversal journals linked to the original. Closed periods block normal posting.

## 8. Authorization model

Use RBAC for actions and contextual scope for data boundaries. Scope levels include tenant, organization, property, department, cost center, vendor relationship and transaction assignment.

Examples:

- `procurement.pr.create`
- `procurement.pr.submit`
- `procurement.pr.approve`
- `procurement.rfq.publish`
- `procurement.quotation.evaluate`
- `procurement.po.issue`
- `vendor.profile.manage`
- `vendor.bank_account.verify`
- `finance.budget.manage`
- `finance.invoice.verify`
- `finance.payment.approve`
- `accounting.journal.post`
- `reports.export`
- `audit.view`

Mandatory separation-of-duties checks include self-approval prevention, independent bank-account verification, separation between payment preparation and final approval, and read-only auditor access.

## 9. Financial data rules

- Store money as `NUMERIC`, never binary floating point.
- Store ISO currency code on every monetary document.
- Keep tax components separate from net and gross amounts.
- Persist exchange rate and base-currency values when foreign currency is introduced.
- Store calculated totals as controlled snapshots and reconcile them against line totals in the domain service.
- Do not silently mutate approved PO, approved invoice, confirmed payment or posted journal records.
- Budget availability must account for approved budget, adjustments, actuals and open commitments without double-counting PR reservations and PO commitments.
- Payment allocations must not exceed payment amount or invoice outstanding amount.

## 10. Security and isolation

- Set tenant context inside each database transaction using `SET LOCAL app.tenant_id = '<uuid>'`.
- Use a non-owner application DB role without `BYPASSRLS`.
- Use a separate privileged migration role.
- Apply RLS to tenant tables and composite tenant-aware foreign keys to relational references.
- Derive user, tenant and vendor identity from authenticated server context, not request payloads.
- Use private storage and short-lived signed URLs after authorization checks.
- Encrypt bank account data using an application-managed key/KMS; never log plaintext account numbers.
- Rate-limit authentication, vendor registration, file upload and public API endpoints.
- Add CSRF/origin controls where applicable, secure cookie settings, session revocation and audit events.
- Do not allow platform support access to customer financial records by default.

## 11. API conventions

- Prefix: `/api/v1`.
- JSON request/response envelopes with stable error codes.
- Cursor pagination for high-volume lists.
- Idempotency keys for submit, issue, post, and payment-related commands.
- Conditional updates/version checks for concurrent edits.
- Server-side validation and permission checks on every command.
- Webhooks are signed, retryable, idempotent and observable.

Example resources:

- `/purchase-requests`
- `/rfqs`
- `/quotations`
- `/purchase-orders`
- `/goods-receipts`
- `/service-entries`
- `/invoices`
- `/payment-batches`
- `/payments`
- `/vendors/me`
- `/reports/budget`

## 12. Test strategy

### Unit tests

Money/tax calculations, budget reservation lifecycle, state transition rules, approval policy evaluation, permission evaluation and journal balance calculation.

### Integration tests

Tenant RLS, composite foreign keys, duplicate invoice detection, PO-to-receipt matching, invoice-to-payment allocation, outbox retry and transactional rollback.

### End-to-end tests

Requester submits PR; approver approves; purchasing invites vendors; vendor submits quotation; purchasing awards and issues PO; receiving confirms delivery; vendor submits invoice; finance verifies and approves; payment is recorded; auditor can trace the entire chain.

### Security tests

Cross-tenant access attempts, vendor-to-vendor isolation, unauthorized attachment access, privilege escalation, self-approval, bank-account change abuse and RLS bypass prevention.

## 13. MVP release gates

1. Tenant and organization setup works.
2. Internal and vendor authentication work.
3. Role and scope authorization is enforced server-side.
4. Vendor onboarding and verification work.
5. PR, approval, RFQ, quotation and PO lifecycle work.
6. Partial receiving and service confirmation work.
7. Budget commitments do not double-count.
8. Invoice matching and AP approval work.
9. Payment scheduling and partial allocations work.
10. Audit trace covers all material state changes.
11. Docker deployment, migration, backup and restore are documented and tested.
12. Automated tests pass in CI.

## 14. Open design items before production

- Exact multi-entity consolidation and intercompany policy.
- Jurisdiction-specific tax rules and tax reporting.
- Document retention and privacy requirements by target market.
- Certified e-invoice and banking integrations.
- Full inventory/warehouse boundary and integrations.
- FX revaluation and consolidated group accounting.
- Approval delegation and emergency procurement policy details.
- Vendor dispute resolution and contract obligation model.

These are deliberately not hardcoded into the first migration. They should be resolved through domain requirements and separate, versioned migrations.
