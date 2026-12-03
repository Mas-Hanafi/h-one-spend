# HOne Spend — Final Technical Delivery & Audit Report

**Project:** HOne Spend — Hospitality Procurement-to-Pay (P2P), Vendor Ecosystem Portal & Operational Finance Platform  
**Date:** 2026-12-03  
**Production URL:** https://h-one-spend.vercel.app  
**Live API Endpoint (Neon Functions):** https://br-icy-silence-beouquku-spendapi.compute.c-9.us-east-2.aws.neon.tech  
**GitHub Repository:** https://github.com/Mas-Hanafi/h-one-spend (`main`)  
**Workspace Path:** `C:\Users\Arjuna\Desktop\Project\Hone-Finance-Dept`

---

## 1. Project Summary

HOne Spend was built from the conceptual engineering specification in `hone-spend-spec/` (preserved untouched as the baseline archive) into a complete, production-hardened hospitality spend management platform tailored for Indonesian multi-property hotels, resorts, restaurants, and cafes (HORECA).

### Core Capabilities Implemented
- **Dual-Workspace Architecture (Strict Isolation):**
  - **Internal Company Workspace (5 Segregation-of-Duties Roles):** `Requester (F&B)`, `GM / Approver`, `Purchasing Officer`, `Finance AP & Tax`, and `Internal Auditor (Read-Only)`.
  - **External Vendor Portal (2 Supplier Accounts):** Dedicated supplier login and isolated `/vendor-portal` routes scoped strictly to each supplier's own `vendor_id` (invited RFQs, quotation submission, PO tracking, invoice & Faktur Pajak submission).
- **End-to-End Procure-to-Pay (P2P) Lifecycle:**
  `Budget Allocation -> Purchase Request (PR) -> SoD Approval -> RFQ & Multi-Vendor Quotation Comparison -> Purchase Order (PO) -> Goods Receipt / Service Entry (GR/SE) -> 2-Way / 3-Way Match Invoice -> Duplicate Detection -> Partial/Full AP Payment -> Balanced Immutable GL Journal -> Audit Trail`.
- **Anti-Double-Counting Budget Control:** Atomic transitions across `pr_reserved_amount`, `po_committed_amount`, and `actual_spent_amount` prevent double deduction as requests convert to POs and invoices.
- **Indonesian Tax Engine (PPN & PPh):** Computes PPN 11% (`ppn_rate`), PPh Pasal 23 Jasa 2%, PPh Pasal 4(2) 10%, and PPh Pasal 21 2.5%, deriving accurate `net_payable_amount` and balanced double-entry journal lines (Expense + PPN Masukan vs. Utang PPh + Utang Usaha AP).
- **Vendor Ecosystem & Maker-Checker Controls:** AES-256-GCM encryption at rest for vendor bank accounts with masked display (`****8821`), Finance maker-checker bank verification required before payment execution, and private S3-compatible document storage via Neon Object Storage with presigned URLs.
- **Material You Royal Indigo UI & Suite Integration:** Full responsive PWA styled with the Material You Royal Indigo palette (`#1B263B`, `#2D5A88`, `#3B82A6`, `#B8D4E3`, `#E8F1F8`, `#F8FBFE`), cross-linked with H One POS (`https://h-one-pos.vercel.app`) and H One HRIS (`https://h-one-hris.vercel.app`).
- **Hybrid Cloud + Self-Hosted Portability:** Deployed live on Vercel + Neon (PostgreSQL 18, Functions, Object Storage, Realtime) with full `Dockerfile` and `docker-compose.yml` included for on-premise / VPS PostgreSQL deployments.

---

## 2. Technical Architecture & Key Engineering Fixes

### Database & Migration Hardening (Neon PostgreSQL 18)
- **Baseline Preservation:** `hone-spend-spec/` was kept completely unmodified.
- **3 Schema Bugs Identified & Fixed (`database/migrations/0001_initial_core.sql`):**
  - `approval_tasks`, `purchase_request_items`, and `outbox_events` were missing composite `UNIQUE (tenant_id, id)` constraints despite being referenced by composite foreign keys (`REFERENCES <table> (tenant_id, id)`), which failed PostgreSQL 18 validation with error `42830`. Added explicit composite unique constraints so all 79 baseline enterprise tables apply cleanly.
- **Runtime Guards & Fail-Closed RLS (`database/migrations/0002_runtime_guards_and_spend_os.sql`):**
  - Applied **94 public tables**, with **91 tables enforcing PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`)** using fail-closed `tenant_id = app.current_tenant_id_text()`.
  - Added database trigger enforcing **Posted Journal Immutability** (blocking `UPDATE`/`DELETE` on posted journals; corrections require reversing entries).
  - Added non-PII `spend_realtime_feed` projection table for Neon Realtime live subscriptions while keeping all 14 operational business tables strictly under `FORCE ROW LEVEL SECURITY`.
- **Database Migration & Seed (`scripts/migrate-neon.mjs`):** Executed cleanly on Neon project `H One Spend` (`proud-silence-35220337`, branch `main` / `br-icy-silence-beouquku`, `aws-us-east-2`).

### Backend API Hardening (`neon/api.ts`)
- **Framework:** Hono REST API (`/api/v1/...`) deployed on Neon Functions (`spendapi`) with Zod v4 request validation and `@neon/functions` connection pooling.
- **Authentication & Session Security:** `scrypt` salted PIN hashing (`crypto.scryptSync` + `crypto.timingSafeEqual`), HMAC-SHA256 signed Bearer tokens, IP-based login rate limiting (25 attempts / 15 min), and per-transaction tenant binding via `set_config('app.tenant_id', ..., true)`.
- **Server-Side RBAC & Segregation of Duties (SoD):**
  - Blocks self-approval of own PR (`HTTP 403`).
  - Blocks all write mutations by `auditor` role (`HTTP 403`).
  - Blocks cross-vendor PO/RFQ/Invoice access (`HTTP 403`).
  - Blocks duplicate vendor invoice numbers (`HTTP 409`).
  - Blocks AP payment execution if vendor bank details are unverified (`HTTP 403`).
- **Private Attachment Security (Neon Object Storage):** Allowlists strictly `application/pdf`, `image/png`, `image/jpeg`, `image/webp` (`<= 3 MB`), rejects SVG XSS uploads (`HTTP 415`), rejects path traversal entity IDs (`HTTP 400`), and serves downloads strictly via short-lived presigned URLs.
- **Strict CORS & Headers:** Allowlists only `https://h-one-spend.vercel.app`, preview aliases, and local dev origins; enforces `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: no-store`.

---

## 3. Quality Assurance, Security Audit & Verification Results

All automated, security, deployment, and interactive browser verification gates were executed directly against live infrastructure and passed:

| Gate | Command / Scope | Observed Result |
| :--- | :--- | :--- |
| **Unit Tests** | `npm test` (`Vitest v5.1.2`, `src/lib/spendDomain.test.ts`) | **PASS** — 13/13 tests passed (Indonesian PPN/PPh, anti-double-counting budgets, 2/3-way match, SoD, masking, `escapeHtml`, OWASP `csvCell`) |
| **Static Type Check** | `npm run typecheck` (`tsc --noEmit`) | **PASS** — 0 TypeScript errors |
| **Production Build** | `npm run build` (`tsc -b && vite build` + PWA) | **PASS** — Clean build (`dist/` generated, manual chunking < 400 kB/chunk, PWA SW precache 13 entries) |
| **Runtime Dependency Audit** | `npm audit --omit=dev` | **PASS** — **0 vulnerabilities** (`found 0 vulnerabilities`) |
| **Full Dependency Audit** | `npm audit` (incl. devDependencies) | **0 critical, 0 high** (only 3 moderate build-time dev-only advisories in `vite-plugin-pwa -> workbox-build -> glob/minimatch`; zero runtime exposure) |
| **Live E2E Security & P2P Suite** | `npm run verify:e2e` (`scripts/verify-spend-e2e.mjs`) | **PASS — 9/9 Gates:**<br>1. Health: HTTP 200 (`tables=94`, `rls=91`)<br>2. Auth Gate: unauthenticated=`401`, wrong PIN=`401`<br>3. Auditor Read-Only: mutation blocked `403`<br>4. Vendor Isolation: cross-PO blocked `403`<br>5. SoD Self-Approval: blocked `403`<br>6. Full P2P Chain (`PR->RFQ->Quote->PO->GR->3-Way Invoice->Dup 409->AP->Payment`): PASS<br>7. Object Storage Security (SVG=`415`, Traversal=`400`, PNG=`201`, Presigned GET=`200`): PASS<br>8. PostgreSQL Posted Journal Immutability Trigger (`DELETE` blocked): PASS<br>9. Neon Realtime Live Audit Feed (25 live rows): PASS |
| **Live Production Security Headers** | `Invoke-WebRequest https://h-one-spend.vercel.app` | **PASS — HTTP 200**, verified `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, strict `Content-Security-Policy`, and `logo-hone-icon.png` (`200`, `image/png`, `66,560 bytes`) |
| **Live Interactive Browser QA** | Host-verified Browser QA on `https://h-one-spend.vercel.app` | **PASS** — Verified Material You Royal Indigo theme, negative auth `401`, Finance AP workspace (Overview, Procurement, Finance AP PPN 11%/PPh 23 2% math, Vendors masked bank `****8821`, Audit Trail balanced double-entry journals), Auditor Read-Only UI, External Vendor Portal strict isolation (`VND-001` only), mobile responsive (`390x844`), **0 console errors**, **0 CSP violations** |

---

## 4. Deployment & Demo Environment

### Live Infrastructure
- **Frontend Production URL:** https://h-one-spend.vercel.app
- **Vercel Project:** `h-one-spend` (`prj_tGyfYuMa4dtoYPBqTxeMi1iVDWLZ`, team `mas-han`)
- **Initial Production Deployment ID:** `dpl_GS79DXoXcfA4sEiRSLVPJKqzmKMS` (`READY`)
- **Neon Database & Functions Project:** `H One Spend` (`proud-silence-35220337`, branch `main`, PostgreSQL 18)
- **Neon API Endpoint:** https://br-icy-silence-beouquku-spendapi.compute.c-9.us-east-2.aws.neon.tech

### Demo Accounts (Synthetic Indonesian Hospitality Dataset)
> **Notice:** All demo entities (`PT H One Hospitality Nusantara`, `H One Grand Hotel Kemang`, `H One Sanctuary Resort Ubud`, vendors, NPWP, and bank accounts) are 100% synthetic demonstration data. No production secrets or real customer records are exposed.

#### Internal Workspace (5 Roles — Segregation of Duties)
| Role | Name | Email | PIN | Permissions Summary |
| :--- | :--- | :--- | :--- | :--- |
| **Requester (F&B)** | Bima Prakoso | `requester@hone-demo.id` | `1001` | Create PRs, view own department requests; blocked from self-approving (`403`) |
| **GM / Approver** | Nadia Kusuma | `approver@hone-demo.id` | `2002` | Approve/reject submitted PRs (SoD enforced) |
| **Purchasing Officer** | Dimas Pratama | `purchasing@hone-demo.id` | `3003` | Create RFQs, compare quotes, award POs, record Goods Receipt / Service Entry |
| **Finance AP & Tax** | Siti Rahmawati | `finance@hone-demo.id` | `4004` | 3-Way Match invoices, verify vendor bank accounts (Maker-Checker), execute AP payments, export CSV |
| **Internal Auditor** | Hendra Wijaya | `auditor@hone-demo.id` | `5005` | Strict Read-Only across all modules, journals, and audit trail (mutations blocked `403`) |

#### External Vendor Portal (Strict Supplier Isolation)
| Supplier | Contact | Email | PIN | Isolation Scope |
| :--- | :--- | :--- | :--- | :--- |
| **PT Nusantara Roastery Sejahtera** (`VND-001`) | Arif Budiman | `vendor.kopi@supplier-demo.id` | `7001` | Sees strictly `VND-001` RFQs, POs, and invoices; blocked from internal data & other vendors |
| **CV Graha Linen & Laundry** (`VND-002`) | Rina Kartika | `vendor.linen@supplier-demo.id` | `7002` | Sees strictly `VND-002` RFQs, POs, and invoices; blocked from internal data & other vendors |

---

## 5. Git Repository Status

- **Repository:** https://github.com/Mas-Hanafi/h-one-spend
- **Branch:** `main`
- **Core Platform Commit:** `60635ed` (`feat: production HOne Spend platform (P2P, Vendor Portal, AP 3-Way Match, PPN/PPh, RLS, Neon & Docker)`)
- **Secret Hygiene:** `.env.local` and `.neon/` are strictly excluded via `.gitignore` and verified absent from Git history.

---

## 6. Remaining Risks & Recommendations

1. **Build-Time Dev Dependency Advisories (Low/Moderate, Non-Runtime):** `npm audit` reports 3 moderate advisories solely inside `vite-plugin-pwa -> workbox-build -> glob/minimatch` (`devDependencies`). Production runtime dependencies (`npm audit --omit=dev`) have **0 vulnerabilities**. Monitor `vite-plugin-pwa` upstream releases for a `workbox-build` bump.
2. **Neon AI Gateway Credits:** The Neon project has AI Gateway provisioned, which requires adding credits in the Neon Console if AI document OCR / invoice parsing features are later enabled; current production P2P workflows operate 100% deterministically without requiring AI credits.
3. **Production Auth Upgrade Path:** Demo PIN authentication (`scrypt` + signed Bearer tokens) is production-safe for controlled pilot/demo rollouts; for multi-property enterprise rollouts, integrate corporate SSO / OIDC (Google Workspace / Microsoft Entra ID) with MFA and short-lived refresh tokens.
4. **DJP Coretax / e-Faktur Integration:** Current CSV exports cover AP, PPN/PPh tax breakdown, and immutable audit trails with OWASP CSV formula-injection neutralization; adding native DJP Coretax XML export is a straightforward Phase 2 extension on top of the existing `spend_invoices` tax columns.
