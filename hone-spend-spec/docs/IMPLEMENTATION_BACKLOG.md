# HOne Spend — Initial Engineering Backlog

## Epic 0 — Repository and developer experience

- Initialize TypeScript monorepo and workspace scripts.
- Add Next.js app and worker entry point.
- Add Docker Compose for web, worker, PostgreSQL and local S3-compatible storage.
- Add environment validation and `.env.example`.
- Add migration runner and clean-database CI job.
- Add lint, typecheck, unit test and build workflows.

**Exit criteria:** a new contributor can clone, configure, run migrations and start the application using documented steps.

## Epic 1 — Identity, tenant and organization foundation

- User identity and sign-in.
- Tenant creation/bootstrap flow.
- Tenant membership and organization membership.
- Organization, legal entity, property, department and cost center CRUD.
- Role and permission registry.
- Scoped role assignment and server-side permission middleware.
- Tenant context middleware and PostgreSQL RLS integration.

**Exit criteria:** a user in Tenant A cannot read or mutate Tenant B data; property and organization scoping is verified on the server.

## Epic 2 — Vendor onboarding

- Vendor account registration.
- Vendor member invitations and role assignment.
- Organization-vendor relationship.
- Vendor documents and verification queue.
- Bank account registration, masking and independent verification.
- Vendor portal navigation and dashboard.

**Exit criteria:** a vendor can register and submit documents; an organization can verify or reject the vendor; vendor access is restricted to its own account and assigned buyer relationships.

## Epic 3 — Purchase request and approval

- PR header and line item editor.
- Department, property, cost center and budget checks.
- Configurable approval policy and policy snapshot.
- Approval inbox, delegation and decisions.
- Return, reject, cancel and resubmit behavior.
- Audit events and notifications.

**Exit criteria:** a requester can submit a PR and authorized approvers can process it with a complete immutable decision history.

## Epic 4 — RFQ and quotation

- RFQ creation from approved PR.
- Vendor invitation and deadlines.
- Vendor quotation form and version history.
- Quotation line and tax calculations.
- Side-by-side bid comparison.
- Evaluation scorecard and award recommendation.
- Award approval.

**Exit criteria:** at least two invited vendors can submit offers; purchasing can compare, evaluate and award while retaining all submitted versions.

## Epic 5 — Purchase order and fulfillment

- PO generation from awarded quotation or approved direct purchase.
- PO approval, issuance and vendor acknowledgement.
- PO revisions/change approval.
- Goods receipt with partial acceptance and rejection.
- Service entry and verification.
- Outstanding delivery and PO close-out.

**Exit criteria:** PO changes and partial fulfillment are fully traceable; received quantities cannot silently exceed accepted tolerance.

## Epic 6 — Budget and operational finance

- Budget, budget lines and approved adjustment.
- Reservation/commitment lifecycle.
- Invoice submission by vendor and finance staff.
- Duplicate detection and 2-way/3-way matching.
- Invoice exception queue and approval.
- AP aging and payment due dates.
- Payment proposal, batch, approval, payment record and allocation.
- Partial payment and failed payment workflow.

**Exit criteria:** budget commitment is not double-counted; outstanding invoice and payment allocation balances reconcile under concurrent tests.

## Epic 7 — Reporting, audit and self-hosted release

- Procurement and vendor dashboards.
- Budget versus actual and committed spend.
- AP aging and payment forecast.
- Vendor performance report.
- Audit trail export.
- Docker deployment, upgrade and backup/restore guide.
- Security policy, issue templates and contributor documentation.

**Exit criteria:** public demo data is synthetic; all core E2E scenarios pass; a clean self-hosted deployment can be installed and restored from backup.

## Epic 8 — Accounting engine (post-MVP)

- Chart of accounts and account mapping.
- Fiscal year and period control.
- Journal generation from approved operational events.
- Balanced posting and reversal.
- General ledger and trial balance.
- Period close controls.
- Financial statements after accounting policy and reporting requirements are specified.

**Exit criteria:** every posted journal is balanced, linked to a source event, immutable and reproducible from tested posting rules.
