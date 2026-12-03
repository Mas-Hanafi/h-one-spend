# HOne Spend — Database Review and Required Domain Guards

This note identifies controls that must be implemented in the domain/service layer or strengthened with additional database constraints before production.

## 1. Tenant boundary vs. organization boundary

The initial schema enforces tenant-aware foreign keys for its core relations and applies PostgreSQL RLS to tenant-owned tables. That prevents many cross-tenant references. Tenant isolation is not the same as organization isolation, however.

Before production, add organization-aware composite keys or equivalent database constraints for at least:

- A purchase request's legal entity, property, department and cost center must belong to its organization.
- An RFQ must only source a purchase request from the same organization and property scope.
- An invited vendor relationship must be qualified for the RFQ's buyer organization.
- A quotation's vendor relationship must match the RFQ's buyer organization.
- A purchase order's legal entity, property, vendor relationship, source PR and source quotation must all be compatible with the PO organization.
- Invoice legal entity, property, vendor relationship and linked PO/receiving/service records must be compatible.
- Payment and payment batch legal entity/currency must be compatible with each allocated invoice.
- A journal's fiscal period must belong to the same legal entity as the journal.
- Cost center and category references must belong to the intended organization/property scope.

Do not rely on frontend dropdown filtering for these checks. Validate them in the domain service and, where practical, reinforce them with composite unique keys, composite foreign keys or constraint triggers.

## 2. Polymorphic references

The following pairs are intentionally polymorphic and cannot be protected by ordinary foreign keys in the current baseline:

- `approval_instances.document_type/document_id`
- `budget_reservations.source_type/source_id`
- `invoice_match_lines.match_type/matched_record_id`
- `attachment_links.entity_type/entity_id`
- `audit_events.entity_type/entity_id`
- `outbox_events.aggregate_type/aggregate_id`
- `journal_entries.source_type/source_id`

Every writer must resolve the referenced record, assert its tenant and organization scope, and record a stable type identifier. Use a closed registry of allowed entity types; never accept arbitrary table names from clients.

## 3. Financial aggregate validations

The database stores line-level amounts and uses numeric precision. The application must still validate aggregate consistency within one transaction:

- PR and PO header totals equal the sum of their lines and tax/discount/shipping components.
- Quotation total equals its item values plus configured charges.
- Invoice total and net payable reconcile to line, tax and withholding components.
- Total payment allocations do not exceed the payment amount.
- Total payment allocations do not exceed each invoice's outstanding balance.
- Goods received and service accepted quantities do not exceed order quantity, except through an authorized tolerance/exception path.
- A budget reservation is converted/released atomically when PR changes to PO, is cancelled, or is invoiced; it must never be counted twice.

Use row locks or serializable/appropriately isolated transactions for concurrent payment allocation and budget reservation operations.

## 4. Vendor bank account controls

`encrypted_account_number` must be encrypted using a managed application key or KMS. Do not use plain reversible encoding. Only display the masked account number by default. A bank account change must create an immutable change event, trigger reverification, and use maker-checker approval before it can be selected for payment.

## 5. RLS operational model

- Set both `app.tenant_id` and `app.user_id` using transaction-local settings at the start of every request transaction.
- The web runtime database role must not own the tables and must not have `BYPASSRLS`.
- Keep a separate migration/maintenance role with tightly controlled credentials.
- For connection pools, use transaction-local context (`SET LOCAL` or `set_config(..., true)`), never a persistent session setting.
- Test missing context, malformed context, cross-tenant reads/writes, background worker execution and migration/bootstrap operations.
- Background jobs must carry a tenant identifier in their trusted payload and establish the same context before database access.

## 6. Journal integrity

The migration includes deferred balance checks and immutability triggers for posted journals. Before production, test these behaviors on the exact supported PostgreSQL versions. The application must create reversal journals rather than changing posted source records. Restrict database privileges so application code cannot disable triggers or alter migration-owned functions.

## 7. Invoice duplicate policy

The schema includes a normalized unique index scoped by tenant, organization, legal entity and vendor relationship. Real-world handling may still need document type, fiscal year or a controlled override process for corrected/reissued documents. Do not automatically discard a suspected duplicate; surface it as a review exception.

## 8. Migration quality gate

Before accepting this migration:

1. Run it against a clean PostgreSQL 15+ database using the intended migration runner.
2. Apply it under the migration role and verify the web role cannot bypass RLS.
3. Run automated schema introspection and ensure every tenant table has an RLS policy.
4. Test composite foreign keys and all cross-organization guard scenarios.
5. Test journal triggers for insert, post, unbalanced post, line mutation, deletion and reversal.
6. Run migration rollback/restore rehearsal in a disposable environment.

The schema is an engineering baseline and must not be described as production-certified until these gates pass.
