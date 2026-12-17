# HOne Spend — Hospitality Procurement, Vendor Ecosystem & Operational Finance OS

> **Live Demo:** [https://h-one-spend.vercel.app](https://h-one-spend.vercel.app) *(EN US default + ID switcher · 100% synthetic Indonesian hospitality dataset)*

**HOne Spend** is an open-source **Procure-to-Pay (P2P), Vendor Ecosystem Portal, and Operational Finance** platform built for hotels, resorts, restaurants, and HORECA groups — licensed under **GNU AGPL-3.0**.

## Key Capabilities

- **Dual-Workspace Isolation:**
  - **Internal Workspace (5 SoD Roles):** Executive Budget Control, Purchase Requests (PR), Approval Inbox (blocks self-approval), RFQ & Side-by-Side Bid Comparison, Purchase Orders (PO), Goods Receipt / Service Entry, Accounts Payable 3-Way Match, AP Aging & Payment Forecast, Vendor Performance Scorecard, Payment Allocation, and Immutable GL Journals.
  - **External Vendor Portal (2 Supplier Accounts):** Strictly isolated per `vendor_id` — receive invited RFQs, submit versioned quotations, acknowledge POs, upload invoices/Faktur Pajak, and track payment status.
- **Indonesian Hospitality Tax & Budget Controls:**
  - Anti-double-counting budget formula: `Available = Approved + Adjustment - Actual - (PR Reserved + PO Committed)`.
  - Automated **2-Way / 3-Way Matching** (`PO + Goods Receipt + Invoice`) + duplicate invoice rejection (`409`).
  - Automatic **PPN 11%**, **PPh Pasal 23 (2%)**, **PPh Pasal 4(2) (10%)**, and **Net Payable** calculation, plus OWASP CSV formula-injection-safe exports.
- **Security & Data Integrity:**
  - **PostgreSQL 18 + Fail-Closed RLS** (`94` public tables, `91` tables enforcing `FORCE ROW LEVEL SECURITY`).
  - Server-side **AES-256-GCM** encryption for vendor bank accounts (masked `****8821`) + Finance Maker-Checker verification before payout.
  - PostgreSQL trigger enforcing **Posted Journal Immutability**.
  - Private document storage via **Neon Object Storage** (`PDF`, `PNG`, `JPEG`, `WEBP` max 3 MB; blocks SVG XSS & path traversal).

## Demo Accounts (Live Production)

| Workspace | Role | Email | PIN |
|---|---|---|---|
| Internal | Requester (F&B) | `requester@hone-demo.id` | `1001` |
| Internal | GM / Approver | `approver@hone-demo.id` | `2002` |
| Internal | Purchasing Officer | `purchasing@hone-demo.id` | `3003` |
| Internal | Finance AP & Tax | `finance@hone-demo.id` | `4004` |
| Internal | Auditor (Read-Only) | `auditor@hone-demo.id` | `5005` |
| Vendor Portal | PT Nusantara Roastery Sejahtera | `vendor.kopi@supplier-demo.id` | `7001` |
| Vendor Portal | CV Graha Linen & Laundry | `vendor.linen@supplier-demo.id` | `7002` |

## Local Development & Self-Hosting

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

**Self-Hosted Docker Compose:**
```bash
docker compose up -d --build
```

**Neon Cloud Migrations & Branch-Isolated E2E:**
```bash
neon deploy --env .env.local
npm run db:migrate
npm run verify:e2e
```

See [SECURITY.md](SECURITY.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for security controls and contribution guidelines.
