# HOne Spend — Engineering Specification Pack

This package contains the initial technical baseline for HOne Spend.

## Contents

- `docs/TECHNICAL_SPECIFICATION.md` — product boundaries, architecture, modules, workflows, security, APIs, and release gates.
- `docs/DATABASE_ERD.md` — logical ERD diagrams and database design rules.
- `database/migrations/0001_initial_core.sql` — PostgreSQL initial core schema.

## Important status note

This is an engineering baseline for implementation and review, not a certified production release. Review the SQL against the exact PostgreSQL version and migration runner used by the project. Add integration tests for RLS, role scopes, transaction state transitions, and financial calculations before exposing a public deployment.

## Database migration

The initial SQL targets PostgreSQL 15+. Run it with a privileged migration role. The web application must use a separate non-owner database role without `BYPASSRLS`.

At the start of every tenant-scoped database transaction, the application must establish tenant context using `SET LOCAL app.tenant_id = '<tenant-uuid>'`. Do not use a session-level setting on pooled connections.

## Suggested next implementation sequence

1. Scaffold the Next.js monorepo and Docker Compose environment.
2. Add the migration runner and apply `0001_initial_core.sql` to a clean database.
3. Add seed fixtures for one organization, two properties, several departments, internal users and sample vendors.
4. Implement tenant context, authentication, role/scope authorization and RLS tests.
5. Implement one complete vertical slice: PR → approval → RFQ → quotation → PO → receiving → invoice → payment record.
6. Add CI gates and backup/restore instructions.
