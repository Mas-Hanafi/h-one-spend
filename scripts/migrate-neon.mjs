import 'dotenv/config';
import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

dotenv.config({ path: '.env.local', override: false });

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Missing DATABASE_URL_UNPOOLED / DATABASE_URL. Run `neon deploy --env .env.local` first.');
  process.exit(1);
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function encryptBankAccount(plainAccount) {
  const secret =
    process.env.SPEND_BANK_ENCRYPTION_KEY ||
    process.env.NEON_REALTIME_SECRET ||
    process.env.DATABASE_URL ||
    'hone-spend-dev-bank-key';
  const key = crypto.createHash('sha256').update(`hone-spend-bank-v1:${secret}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainAccount, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes256gcm$${iv.toString('hex')}$${tag.toString('hex')}$${enc.toString('hex')}`;
}

const TENANT_ID = 'tenant-hone-hosp-01';

const client = new pg.Client({ connectionString });

async function run() {
  await client.connect();
  try {
    // 1. Apply and verify baseline spec migration 0001_initial_core.sql (78 tables + 75 RLS policies)
    const { rows: checkCore } = await client.query(
      `SELECT to_regclass('public.purchase_requests') AS core_tbl`
    );
    if (!checkCore[0]?.core_tbl) {
      const sql0001 = fs.readFileSync(
        path.resolve('database/migrations/0001_initial_core.sql'),
        'utf8'
      );
      await client.query(sql0001);
      console.log('[OK] Applied baseline spec migration 0001_initial_core.sql');
    } else {
      console.log('[OK] Baseline spec migration 0001_initial_core.sql already applied');
    }

    // 2. Apply runtime P2P + Vendor Portal + Indonesian Tax + Strict RLS migration 0002
    const sql0002 = fs.readFileSync(
      path.resolve('database/migrations/0002_runtime_guards_and_spend_os.sql'),
      'utf8'
    );
    await client.query(sql0002);
    console.log('[OK] Applied runtime migration 0002_runtime_guards_and_spend_os.sql');

    // 3. Seed realistic synthetic Indonesian Hospitality Demo Tenant inside strict tenant transaction
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT_ID]);

    // Properties
    const properties = [
      ['prop-kmg', TENANT_ID, 'KMG', 'H One Grand Hotel Kemang', 'PT H One Hospitality Nusantara', '01.824.510.2-015.000', 'Jakarta Selatan', 'hotel'],
      ['prop-ubd', TENANT_ID, 'UBD', 'H One Sanctuary Resort Ubud', 'PT H One Resort Bali', '01.824.511.9-907.000', 'Gianyar, Bali', 'resort'],
    ];
    for (const p of properties) {
      await client.query(
        `INSERT INTO spend_properties (id, tenant_id, code, name, legal_entity, npwp, city, property_type)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
        p
      );
    }

    // Departments
    const departments = [
      ['dept-kmg-fnb', TENANT_ID, 'prop-kmg', 'FNB', 'F&B Kitchen & Bar', 'CC-KMG-101'],
      ['dept-kmg-hsk', TENANT_ID, 'prop-kmg', 'HSK', 'Housekeeping & Laundry', 'CC-KMG-102'],
      ['dept-kmg-eng', TENANT_ID, 'prop-kmg', 'ENG', 'Engineering & Maintenance', 'CC-KMG-103'],
      ['dept-ubd-fnb', TENANT_ID, 'prop-ubd', 'FNB', 'F&B Resort Dining', 'CC-UBD-201'],
      ['dept-ubd-hsk', TENANT_ID, 'prop-ubd', 'HSK', 'Villa Housekeeping', 'CC-UBD-202'],
    ];
    for (const d of departments) {
      await client.query(
        `INSERT INTO spend_departments (id, tenant_id, property_id, code, name, cost_center_code)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        d
      );
    }

    // Users (5 Internal SoD Roles + 2 Isolated External Vendor Accounts)
    const users = [
      ['usr-req-01', TENANT_ID, 'requester@hone-demo.id', 'Rendra Mahesa', 'requester', 'internal', 'prop-kmg', 'dept-kmg-fnb', null, '1001'],
      ['usr-app-01', TENANT_ID, 'approver@hone-demo.id', 'Nadia Kusuma', 'approver', 'internal', 'prop-kmg', null, null, '2002'],
      ['usr-pur-01', TENANT_ID, 'purchasing@hone-demo.id', 'Bima Pradipta', 'purchasing', 'internal', 'prop-kmg', null, null, '3003'],
      ['usr-fin-01', TENANT_ID, 'finance@hone-demo.id', 'Siti Rahmawati', 'finance', 'internal', null, null, null, '4004'],
      ['usr-aud-01', TENANT_ID, 'auditor@hone-demo.id', 'Hendra Wijaya', 'auditor', 'internal', null, null, null, '5005'],
      ['usr-vnd-01', TENANT_ID, 'vendor.kopi@supplier-demo.id', 'Arman Setiawan', 'vendor', 'vendor', null, null, 'vnd-roastery', '7001'],
      ['usr-vnd-02', TENANT_ID, 'vendor.linen@supplier-demo.id', 'Dewi Anggraini', 'vendor', 'vendor', null, null, 'vnd-linen', '7002'],
    ];
    for (const u of users) {
      await client.query(
        `INSERT INTO spend_users (id, tenant_id, email, full_name, role, workspace, property_id, department_id, vendor_id, pin_hash, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)
         ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, workspace = EXCLUDED.workspace, vendor_id = EXCLUDED.vendor_id, is_active = true`,
        [u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], u[8], hashPin(u[9])]
      );
    }

    // Vendors (Encrypted Bank Accounts + Verification Status)
    const vendors = [
      [
        'vnd-roastery', TENANT_ID, 'VND-001', 'PT Nusantara Roastery Sejahtera', 'Food & Beverage',
        '02.411.882.1-012.000', 'sales@roastery-demo.id', '021-5000-7101', 'Jakarta Selatan', 'approved',
        'Bank Mandiri', 'PT Nusantara Roastery Sejahtera', '****8821', encryptBankAccount('1240009918821'),
        true, 'Siti Rahmawati', '2026-11-15T09:00:00Z', 97.5, '2027-06-30',
      ],
      [
        'vnd-linen', TENANT_ID, 'VND-002', 'CV Graha Linen & Laundry', 'Housekeeping',
        '03.522.104.7-018.000', 'ops@grahalinen-demo.id', '021-5000-7102', 'Tangerang', 'approved',
        'Bank BCA', 'CV Graha Linen & Laundry', '****4419', encryptBankAccount('5270019944419'),
        true, 'Siti Rahmawati', '2026-11-18T10:30:00Z', 94.0, '2027-03-31',
      ],
      [
        'vnd-teknik', TENANT_ID, 'VND-003', 'PT Prima Teknik Hospitality', 'Engineering',
        '02.990.341.5-014.000', 'service@primateknik-demo.id', '021-5000-7103', 'Bekasi', 'under_review',
        'Bank BNI', 'PT Prima Teknik Hospitality', '****6032', encryptBankAccount('0881200456032'),
        false, null, null, 91.0, '2026-12-31',
      ],
    ];
    for (const v of vendors) {
      await client.query(
        `INSERT INTO spend_vendors (
          id, tenant_id, code, name, category, npwp, email, phone, city, status,
          bank_name, bank_holder, bank_account_masked, bank_account_encrypted,
          bank_verified, bank_verified_by, bank_verified_at, sla_score, contract_end_date
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
        ON CONFLICT (id) DO NOTHING`,
        v
      );
    }

    // Budgets 2026
    const budgets = [
      ['bdg-kmg-fnb', TENANT_ID, 'prop-kmg', 'dept-kmg-fnb', 2026, 'Food & Beverage', 240000000, 15000000, 18500000, 26500000, 38500000],
      ['bdg-kmg-hsk', TENANT_ID, 'prop-kmg', 'dept-kmg-hsk', 2026, 'Housekeeping', 160000000, 0, 0, 14000000, 22000000],
      ['bdg-kmg-eng', TENANT_ID, 'prop-kmg', 'dept-kmg-eng', 2026, 'Engineering', 120000000, 5000000, 12000000, 0, 19500000],
      ['bdg-ubd-fnb', TENANT_ID, 'prop-ubd', 'dept-ubd-fnb', 2026, 'Food & Beverage', 190000000, 0, 0, 0, 41000000],
    ];
    for (const b of budgets) {
      await client.query(
        `INSERT INTO spend_budgets (
          id, tenant_id, property_id, department_id, fiscal_year, category,
          approved_amount, adjustment_amount, pr_reserved_amount, po_committed_amount, actual_spent_amount
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
        b
      );
    }

    // Purchase Requests
    await client.query(
      `INSERT INTO spend_purchase_requests (
        id, tenant_id, pr_number, property_id, department_id, budget_id,
        requester_user_id, requester_name, title, category, needed_date, is_emergency,
        justification, items, estimated_total, status, approved_by_user_id, approved_by_name, approval_note, approved_at
      ) VALUES
      (
        'pr-2026-0001', $1, 'PR-KMG-2612-0001', 'prop-kmg', 'dept-kmg-fnb', 'bdg-kmg-fnb',
        'usr-req-01', 'Rendra Mahesa', 'Pengadaan Biji Kopi Arabika & Susu Barista Q4', 'Food & Beverage',
        '2026-12-10', false, 'Stok bahan utama coffee lounge & breakfast buffet menjelang libur akhir tahun.',
        $2::jsonb, 26500000, 'ordered', 'usr-app-01', 'Nadia Kusuma', 'Disetujui sesuai plafon budget F&B', now() - interval '4 days'
      ),
      (
        'pr-2026-0002', $1, 'PR-KMG-2612-0002', 'prop-kmg', 'dept-kmg-hsk', 'bdg-kmg-hsk',
        'usr-req-01', 'Rendra Mahesa', 'Jasa Laundry Linen & Pengadaan Handuk Kamar Deluxe', 'Housekeeping',
        '2026-12-12', false, 'Kontrak rutin pencucian linen kamar & penambahan stok handuk 400 GSM.',
        $3::jsonb, 14000000, 'ordered', 'usr-app-01', 'Nadia Kusuma', 'Approved untuk 3-way match jasa', now() - interval '3 days'
      ),
      (
        'pr-2026-0003', $1, 'PR-KMG-2612-0003', 'prop-kmg', 'dept-kmg-fnb', 'bdg-kmg-fnb',
        'usr-req-01', 'Rendra Mahesa', 'Pengadaan Peralatan Buffet & Chafing Dish Stainless', 'Food & Beverage',
        '2026-12-18', false, 'Persiapan gala dinner & corporate banquet Desember 2026.',
        $4::jsonb, 18500000, 'pending_approval', null, null, null, null
      ),
      (
        'pr-2026-0004', $1, 'PR-KMG-2612-0004', 'prop-kmg', 'dept-kmg-eng', 'bdg-kmg-eng',
        'usr-req-01', 'Rendra Mahesa', 'Perbaikan Darurat Chiller Dapur Utama (Emergency)', 'Engineering',
        '2026-12-05', true, 'Kompresor chiller daging mengalami penurunan suhu; butuh penanganan darurat.',
        $5::jsonb, 12000000, 'sourcing', 'usr-app-01', 'Nadia Kusuma', 'Disetujui jalur Emergency Procurement', now() - interval '1 day'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify([
          { name: 'Biji Kopi Arabika House Blend (Kg)', qty: 60, uom: 'Kg', unitPrice: 275000, lineTotal: 16500000 },
          { name: 'Susu Fresh Milk Barista (Kartun 12L)', qty: 40, uom: 'Kartun', unitPrice: 250000, lineTotal: 10000000 },
        ]),
        JSON.stringify([
          { name: 'Jasa Laundry Linen & Duvet Cover (Bulanan)', qty: 1, uom: 'Paket', unitPrice: 14000000, lineTotal: 14000000 },
        ]),
        JSON.stringify([
          { name: 'Roll-Top Chafing Dish 9L Stainless', qty: 10, uom: 'Unit', unitPrice: 1450000, lineTotal: 14500000 },
          { name: 'Induction Warmer Plate Buffet', qty: 4, uom: 'Unit', unitPrice: 1000000, lineTotal: 4000000 },
        ]),
        JSON.stringify([
          { name: 'Jasa Overhaul & Penggantian Kompresor Chiller', qty: 1, uom: 'Lot', unitPrice: 12000000, lineTotal: 12000000 },
        ]),
      ]
    );

    // RFQs (1 awarded, 1 active published for Vendor Portal bidding!)
    await client.query(
      `INSERT INTO spend_rfqs (
        id, tenant_id, rfq_number, pr_id, property_id, title,
        invited_vendor_ids, items, deadline, status, awarded_quotation_id, award_reason, created_by_user_id
      ) VALUES
      (
        'rfq-2026-0001', $1, 'RFQ-KMG-2612-0001', 'pr-2026-0001', 'prop-kmg',
        'Tender Bahan Kopi & Susu Barista Q4 Kemang',
        $2::jsonb, $3::jsonb, now() + interval '5 days', 'awarded', 'quo-2026-0001',
        'Harga kompetitif, SLA 97.5%, dan lead time 2 hari.', 'usr-pur-01'
      ),
      (
        'rfq-2026-0002', $1, 'RFQ-KMG-2612-0002', 'pr-2026-0004', 'prop-kmg',
        'RFQ Penawaran Paket Maintenance & Supplies Operasional Desember',
        $4::jsonb, $5::jsonb, now() + interval '4 days', 'published', null, null, 'usr-pur-01'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify(['vnd-roastery', 'vnd-linen']),
        JSON.stringify([
          { name: 'Biji Kopi Arabika House Blend (Kg)', qty: 60, uom: 'Kg', estPrice: 275000 },
          { name: 'Susu Fresh Milk Barista (Kartun 12L)', qty: 40, uom: 'Kartun', estPrice: 250000 },
        ]),
        JSON.stringify(['vnd-roastery', 'vnd-linen', 'vnd-teknik']),
        JSON.stringify([
          { name: 'Paket Overhaul & Sparepart Operasional Kitchen/Room', qty: 1, uom: 'Lot', estPrice: 12000000 },
        ]),
      ]
    );

    // Quotations
    await client.query(
      `INSERT INTO spend_quotations (
        id, tenant_id, rfq_id, vendor_id, vendor_name, version, items,
        subtotal, shipping_fee, ppn_amount, total_amount, lead_time_days, payment_terms, notes, status
      ) VALUES
      (
        'quo-2026-0001', $1, 'rfq-2026-0001', 'vnd-roastery', 'PT Nusantara Roastery Sejahtera', 1,
        $2::jsonb, 26000000, 0, 2860000, 28860000, 2, 'NET 14', 'Gratis pengiriman area Jakarta Selatan + fresh roast batch.', 'awarded'
      ),
      (
        'quo-2026-0002', $1, 'rfq-2026-0002', 'vnd-teknik', 'PT Prima Teknik Hospitality', 1,
        $3::jsonb, 11500000, 250000, 1292500, 13042500, 1, 'NET 14', 'Garansi kompresor 6 bulan, teknisi siap hari ini.', 'submitted'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify([
          { name: 'Biji Kopi Arabika House Blend (Kg)', qty: 60, unitPrice: 270000, lineTotal: 16200000 },
          { name: 'Susu Fresh Milk Barista (Kartun 12L)', qty: 40, unitPrice: 245000, lineTotal: 9800000 },
        ]),
        JSON.stringify([
          { name: 'Paket Overhaul & Sparepart Operasional Kitchen/Room', qty: 1, unitPrice: 11500000, lineTotal: 11500000 },
        ]),
      ]
    );

    // Purchase Orders (1 received Goods PO, 1 received Service PO with PPh 23!)
    await client.query(
      `INSERT INTO spend_purchase_orders (
        id, tenant_id, po_number, pr_id, rfq_id, quotation_id, property_id, department_id, budget_id,
        vendor_id, vendor_name, po_type, items, subtotal, ppn_rate, ppn_amount, total_amount,
        payment_terms, status, issued_by_user_id, acknowledged_at
      ) VALUES
      (
        'po-2026-0001', $1, 'PO-KMG-2612-0001', 'pr-2026-0001', 'rfq-2026-0001', 'quo-2026-0001',
        'prop-kmg', 'dept-kmg-fnb', 'bdg-kmg-fnb', 'vnd-roastery', 'PT Nusantara Roastery Sejahtera',
        'goods', $2::jsonb, 26000000, 11.00, 2860000, 28860000, 'NET 14', 'received', 'usr-pur-01', now() - interval '3 days'
      ),
      (
        'po-2026-0002', $1, 'PO-KMG-2612-0002', 'pr-2026-0002', null, null,
        'prop-kmg', 'dept-kmg-hsk', 'bdg-kmg-hsk', 'vnd-linen', 'CV Graha Linen & Laundry',
        'service', $3::jsonb, 14000000, 11.00, 1540000, 15540000, 'NET 30', 'received', 'usr-pur-01', now() - interval '2 days'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify([
          { name: 'Biji Kopi Arabika House Blend (Kg)', qty: 60, unitPrice: 270000, lineTotal: 16200000 },
          { name: 'Susu Fresh Milk Barista (Kartun 12L)', qty: 40, unitPrice: 245000, lineTotal: 9800000 },
        ]),
        JSON.stringify([
          { name: 'Jasa Laundry Linen & Duvet Cover (Bulanan)', qty: 1, unitPrice: 14000000, lineTotal: 14000000 },
        ]),
      ]
    );

    // Goods Receipt & Service Entry
    await client.query(
      `INSERT INTO spend_goods_receipts (
        id, tenant_id, gr_number, po_id, vendor_id, receipt_type, delivery_note_no,
        received_items, received_value, discrepancy_note, received_by_user_id, received_by_name
      ) VALUES
      (
        'gr-2026-0001', $1, 'GR-KMG-2612-0001', 'po-2026-0001', 'vnd-roastery', 'goods_receipt', 'SJ-NRS-8891',
        $2::jsonb, 26000000, '', 'usr-pur-01', 'Bima Pradipta'
      ),
      (
        'gr-2026-0002', $1, 'SE-KMG-2612-0002', 'po-2026-0002', 'vnd-linen', 'service_entry', 'BAST-GLL-4410',
        $3::jsonb, 14000000, '', 'usr-pur-01', 'Bima Pradipta'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify([
          { name: 'Biji Kopi Arabika House Blend (Kg)', orderedQty: 60, receivedQty: 60, unitPrice: 270000 },
          { name: 'Susu Fresh Milk Barista (Kartun 12L)', orderedQty: 40, receivedQty: 40, unitPrice: 245000 },
        ]),
        JSON.stringify([
          { name: 'Jasa Laundry Linen & Duvet Cover (Bulanan)', orderedQty: 1, receivedQty: 1, unitPrice: 14000000 },
        ]),
      ]
    );

    // Invoices (1 Paid with 3-way match, 1 Approved awaiting Payment with PPN 11% + PPh 23 2%!)
    await client.query(
      `INSERT INTO spend_invoices (
        id, tenant_id, invoice_number, faktur_pajak_no, po_id, gr_id, property_id,
        vendor_id, vendor_name, invoice_date, due_date,
        subtotal, ppn_rate, ppn_amount, pph_type, pph_amount, gross_amount, net_payable, paid_amount,
        match_type, match_status, variance_amount, status, submitted_by_user_id, approved_by_user_id, approved_at
      ) VALUES
      (
        'inv-2026-0001', $1, 'INV-NRS-2026-119', '010.008-26.44910211', 'po-2026-0001', 'gr-2026-0001', 'prop-kmg',
        'vnd-roastery', 'PT Nusantara Roastery Sejahtera', '2026-12-01', '2026-12-15',
        26000000, 11.00, 2860000, 'NONE', 0, 28860000, 28860000, 28860000,
        '3-way', 'matched', 0, 'paid', 'usr-vnd-01', 'usr-fin-01', now() - interval '2 days'
      ),
      (
        'inv-2026-0002', $1, 'INV-GLL-2026-088', '010.008-26.44910355', 'po-2026-0002', 'gr-2026-0002', 'prop-kmg',
        'vnd-linen', 'CV Graha Linen & Laundry', '2026-12-02', '2027-01-01',
        14000000, 11.00, 1540000, 'PPH23_2', 280000, 15540000, 15260000, 0,
        '3-way', 'matched', 0, 'approved', 'usr-vnd-02', 'usr-fin-01', now() - interval '1 day'
      )
      ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID]
    );

    // Payment Record for INV-NRS-2026-119
    await client.query(
      `INSERT INTO spend_payments (
        id, tenant_id, payment_number, invoice_id, vendor_id, vendor_name,
        amount, payment_method, bank_reference, payment_date, status, created_by_user_id, created_by_name
      ) VALUES (
        'pay-2026-0001', $1, 'PAY-KMG-2612-0001', 'inv-2026-0001', 'vnd-roastery', 'PT Nusantara Roastery Sejahtera',
        28860000, 'BANK_TRANSFER', 'MDR-TRX-20261202-88412', '2026-12-02', 'confirmed', 'usr-fin-01', 'Siti Rahmawati'
      ) ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID]
    );

    // Balanced Immutable Double-Entry Journals
    await client.query(
      `INSERT INTO spend_journals (
        id, tenant_id, journal_number, source_type, source_id, posting_date, description,
        lines, total_debit, total_credit, status, posted_by
      ) VALUES
      (
        'jrn-2026-0001', $1, 'JRN-2612-0001', 'invoice', 'inv-2026-0001', '2026-12-01',
        'Pengakuan Utang Usaha & PPN Masukan — INV-NRS-2026-119',
        $2::jsonb, 28860000, 28860000, 'posted', 'Siti Rahmawati'
      ),
      (
        'jrn-2026-0002', $1, 'JRN-2612-0002', 'payment', 'pay-2026-0001', '2026-12-02',
        'Pelunasan Utang Usaha via Bank Mandiri — PAY-KMG-2612-0001',
        $3::jsonb, 28860000, 28860000, 'posted', 'Siti Rahmawati'
      ),
      (
        'jrn-2026-0003', $1, 'JRN-2612-0003', 'invoice', 'inv-2026-0002', '2026-12-02',
        'Pengakuan Beban Jasa Laundry, PPN Masukan & Utang PPh 23 — INV-GLL-2026-088',
        $4::jsonb, 15540000, 15540000, 'posted', 'Siti Rahmawati'
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        TENANT_ID,
        JSON.stringify([
          { coa: '5101', accountName: 'Beban Bahan F&B', debit: 26000000, credit: 0 },
          { coa: '1151', accountName: 'PPN Masukan (11%)', debit: 2860000, credit: 0 },
          { coa: '2101', accountName: 'Utang Usaha Vendor', debit: 0, credit: 28860000 },
        ]),
        JSON.stringify([
          { coa: '2101', accountName: 'Utang Usaha Vendor', debit: 28860000, credit: 0 },
          { coa: '1112', accountName: 'Kas & Bank Operasional', debit: 0, credit: 28860000 },
        ]),
        JSON.stringify([
          { coa: '5202', accountName: 'Beban Laundry & Housekeeping', debit: 14000000, credit: 0 },
          { coa: '1151', accountName: 'PPN Masukan (11%)', debit: 1540000, credit: 0 },
          { coa: '2123', accountName: 'Utang PPh Pasal 23 (2%)', debit: 0, credit: 280000 },
          { coa: '2101', accountName: 'Utang Usaha Vendor (Net)', debit: 0, credit: 15260000 },
        ]),
      ]
    );

    // Seed Audit Events
    await client.query(
      `INSERT INTO spend_audit_events (
        id, tenant_id, actor_user_id, actor_name, actor_role, action, entity_type, entity_id, summary, metadata
      ) VALUES
      ('aud-init-1', $1, 'usr-req-01', 'Rendra Mahesa', 'requester', 'pr.submitted', 'purchase_request', 'pr-2026-0001', 'Mengajukan PR-KMG-2612-0001 senilai Rp26.500.000', '{"prNumber":"PR-KMG-2612-0001"}'::jsonb),
      ('aud-init-2', $1, 'usr-app-01', 'Nadia Kusuma', 'approver', 'pr.approved', 'purchase_request', 'pr-2026-0001', 'Menyetujui PR-KMG-2612-0001 (SoD terverifikasi)', '{"prNumber":"PR-KMG-2612-0001"}'::jsonb),
      ('aud-init-3', $1, 'usr-pur-01', 'Bima Pradipta', 'purchasing', 'po.issued', 'purchase_order', 'po-2026-0001', 'Menerbitkan PO-KMG-2612-0001 ke PT Nusantara Roastery Sejahtera', '{"poNumber":"PO-KMG-2612-0001"}'::jsonb),
      ('aud-init-4', $1, 'usr-fin-01', 'Siti Rahmawati', 'finance', 'payment.confirmed', 'payment', 'pay-2026-0001', 'Konfirmasi pelunasan PAY-KMG-2612-0001 sebesar Rp28.860.000', '{"paymentNumber":"PAY-KMG-2612-0001"}'::jsonb)
      ON CONFLICT (id) DO NOTHING`,
      [TENANT_ID]
    );

    await client.query(
      `INSERT INTO spend_realtime_feed (id, tenant_id, actor_role, action, summary)
       SELECT id, tenant_id, actor_role, action, summary FROM spend_audit_events
       ON CONFLICT (id) DO NOTHING`
    );

    await client.query('COMMIT');

    // Verify total table counts & RLS counts
    const { rows: tableStats } = await client.query(`
      SELECT
        count(*) FILTER (WHERE schemaname = 'public') AS total_tables,
        count(*) FILTER (WHERE schemaname = 'public' AND rowsecurity = true) AS rls_tables
      FROM pg_tables
      WHERE schemaname = 'public'
    `);
    console.log(
      `[OK] HOne Spend migration & demo seed complete! Public tables=${tableStats[0].total_tables}, RLS-enabled tables=${tableStats[0].rls_tables}`
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
