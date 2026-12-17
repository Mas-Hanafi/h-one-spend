# HOne Spend — Hospitality Procurement, Vendor Ecosystem & Operational Finance OS

> **Live Production & Demo:** [https://h-one-spend.vercel.app](https://h-one-spend.vercel.app)

**HOne Spend** adalah platform **Procure-to-Pay (P2P), Vendor Ecosystem Portal, dan Operational Finance** untuk industri perhotelan, resort, dan grup HORECA. Dirancang dengan arsitektur **Hybrid (SaaS Cloud & Self-Hosted Docker)** dari satu codebase, kontrol keamanan **PostgreSQL Row-Level Security (RLS)**, **Segregation of Duties (SoD)**, perpajakan pembelian Indonesia (**PPN 11% + PPh 23 / PPh 4(2) + Faktur Pajak**), serta **Immutable Double-Entry Journals**.

## Fitur Utama

- **Dual-Workspace Terisolasi**:
  - **Internal Workspace**: Executive Budget Control, Purchase Request (PR), Approval Inbox (SoD), RFQ & Side-by-Side Bid Comparison, Purchase Order (PO), Goods Receipt / Service Entry (parsial/penuh), Accounts Payable 3-Way Match, Payment Allocation, Vendor Management, dan Audit Traceability & Jurnal GL.
  - **External Vendor Portal**: Terisolasi ketat per vendor — menerima undangan RFQ, mengajukan Quotation berversi, konfirmasi (Acknowledge) PO, mengajukan Invoice + lampiran ke Object Storage, dan memantau status pembayaran.
- **Kontrol Finansial & Perpajakan Indonesia**:
  - Rumus Budget anti *double-counting*: `Available = Approved + Adjustment − Actual − (PR Reserved + PO Committed)`.
  - **3-Way Matching** otomatis (`PO + Goods Receipt/BAST + Vendor Invoice`) + **Duplicate Invoice Detection**.
  - Perhitungan otomatis **PPN Masukan (11%)**, **PPh Pasal 23 (2%)**, **PPh Pasal 4(2) (10%)**, dan **Net Payable**, ditambah **Ekspor CSV AP & Audit Trail** aman dari CSV Formula Injection.
- **Keamanan & Integritas Data**:
  - **PostgreSQL 18 + Strict Fail-Closed RLS** (`93` tabel publik, `91` tabel RLS aktif, termasuk `0001_initial_core.sql` yang telah diaudit dan diperbaiki).
  - Enkripsi rekening bank vendor **AES-256-GCM** di server (tampil termasking `****8821`) + Maker-Checker Finance sebelum pencairan dana.
  - Trigger PostgreSQL mencegah perubahan/penghapusan jurnal yang sudah di-posting (`posted`).
  - Upload dokumen legal/invoice privat ke **Neon Object Storage** (hanya PDF/PNG/JPG/WEBP maks 3 MB; blokir SVG XSS & path traversal).

## Akun Demo (Live Production)

| Workspace | Peran | Email | PIN |
|---|---|---|---|
| Internal | Requester (F&B) | `requester@hone-demo.id` | `1001` |
| Internal | GM / Approver | `approver@hone-demo.id` | `2002` |
| Internal | Purchasing Officer | `purchasing@hone-demo.id` | `3003` |
| Internal | Finance AP & Tax | `finance@hone-demo.id` | `4004` |
| Internal | Auditor (Read-Only) | `auditor@hone-demo.id` | `5005` |
| Vendor Portal | PT Nusantara Roastery Sejahtera | `vendor.kopi@supplier-demo.id` | `7001` |
| Vendor Portal | CV Graha Linen & Laundry | `vendor.linen@supplier-demo.id` | `7002` |

## Menjalankan Secara Lokal / Self-Hosted

```bash
npm install
npm test
npm run typecheck
npm run build
```

**Self-Hosted Docker Compose:**
```bash
docker compose up -d --build
```

**Migrasi & Verifikasi E2E (Neon Cloud):**
```bash
neon deploy --env .env.local
npm run db:migrate
npm run verify:e2e
```

`npm run verify:e2e` never touches your main database. It creates a throwaway Neon branch, deploys the API to it, runs the 9 gates there and deletes the branch (`--keep` keeps it). It needs the Neon CLI signed in and a project id from `NEON_PROJECT_ID`, `--project-id` or the `.neon` file. Running `scripts/verify-spend-e2e.mjs` directly against a database refuses unless `E2E_ALLOW_DEFAULT=1`, because the test data it writes (including immutable journals) cannot be removed.
