import dotenv from 'dotenv';
import pg from 'pg';
import { createRealtimeClient, nodePostgresParsers } from '@neon/realtime/client';

dotenv.config({ path: '.env.local', override: false });

const branchId = process.env.NEON_BRANCH_ID;
const hostSuffix = process.env.NEON_FUNCTION_HOST_SUFFIX;
const realtimeUrl = process.env.NEON_REALTIME_URL;
const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;

if (!branchId || !hostSuffix || !dbUrl) {
  console.error('Missing Neon environment variables in .env.local');
  process.exit(1);
}

// This suite writes PRs, invoices, payments and immutable journals that can never be removed again.
// Run it through `npm run verify:e2e` (throwaway branch). Pointing it at the default branch needs an explicit opt-in.
if (process.env.E2E_BRANCH_RUN !== '1' && process.env.E2E_ALLOW_DEFAULT !== '1') {
  console.error('Refusing to run: this would leave test data in the database behind this .env.local.');
  console.error('Use `npm run verify:e2e`, or set E2E_ALLOW_DEFAULT=1 if you really mean to test this database.');
  process.exit(1);
}

const API_URL = `https://${branchId}-spendapi${hostSuffix}`;
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function login(email, pin) {
  const res = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, pin }),
  });
  const json = await res.json();
  if (!res.ok || !json.token) throw new Error(`Login failed for ${email}: HTTP ${res.status}`);
  return {
    token: json.token,
    user: json.user,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${json.token}` },
  };
}

async function main() {
  console.log('=== HOne Spend — End-to-End Security, SoD, RLS & Full P2P Verification ===');
  console.log('API URL:', API_URL);

  // [1/9] Health & Schema Check
  const healthRes = await fetch(`${API_URL}/api/v1/health`);
  const health = await healthRes.json();
  console.log(`[1/9] Health: HTTP ${healthRes.status}, tables=${health.postgres?.totalTables}, rls=${health.postgres?.rlsTables}`);
  if (!healthRes.ok || !health.postgres?.connected || health.postgres.rlsTables < 85) {
    throw new Error('Health / RLS table count check failed');
  }

  // [2/9] Unauthenticated & Wrong PIN Gate
  const unauth = await fetch(`${API_URL}/api/v1/bootstrap`);
  if (unauth.status !== 401) throw new Error(`Expected 401 unauthenticated, got ${unauth.status}`);
  const wrongPin = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'finance@hone-demo.id', pin: '9999' }),
  });
  if (wrongPin.status !== 401) throw new Error(`Expected 401 wrong PIN, got ${wrongPin.status}`);
  console.log('[2/9] Auth Gate: unauthenticated=401, wrongPIN=401 PASS');

  // Login all roles
  const requester = await login('requester@hone-demo.id', '1001');
  const approver = await login('approver@hone-demo.id', '2002');
  const purchasing = await login('purchasing@hone-demo.id', '3003');
  const finance = await login('finance@hone-demo.id', '4004');
  const auditor = await login('auditor@hone-demo.id', '5005');
  const vendorA = await login('vendor.kopi@supplier-demo.id', '7001');
  const vendorB = await login('vendor.linen@supplier-demo.id', '7002');

  // [3/9] Auditor Read-Only Enforcement
  const audMut = await fetch(`${API_URL}/api/v1/purchase-requests`, {
    method: 'POST',
    headers: auditor.headers,
    body: JSON.stringify({
      propertyId: 'prop-kmg',
      departmentId: 'dept-kmg-fnb',
      title: 'Auditor should fail',
      category: 'Food & Beverage',
      neededDate: '2026-12-20',
      justification: 'Read-only test',
      items: [{ name: 'Test', qty: 1, uom: 'Unit', unitPrice: 1000 }],
    }),
  });
  if (audMut.status !== 403) throw new Error(`Expected 403 for Auditor mutation, got ${audMut.status}`);
  console.log('[3/9] Auditor Read-Only Enforcement: mutation blocked with HTTP 403 PASS');

  // [4/9] Vendor-to-Vendor Isolation
  const vABoot = await (await fetch(`${API_URL}/api/v1/bootstrap`, { headers: vendorA.headers })).json();
  const hasOtherVendor = vABoot.data.vendors.some((v) => v.id !== 'vnd-roastery');
  if (hasOtherVendor) throw new Error('Vendor A received another vendor profile!');
  const crossPoAck = await fetch(`${API_URL}/api/v1/purchase-orders/po-2026-0002/acknowledge`, {
    method: 'POST',
    headers: vendorA.headers,
  });
  if (crossPoAck.status !== 403) throw new Error(`Expected 403 for Vendor A acknowledging Vendor B PO, got ${crossPoAck.status}`);
  console.log('[4/9] Vendor-to-Vendor Isolation: Vendor A scoped & cross-PO blocked with HTTP 403 PASS');

  // [5/9] Full P2P Chain + Segregation of Duties (Self-Approval Block!)
  // Approver creates a PR and tries to approve own PR -> MUST return 403!
  const selfPrRes = await fetch(`${API_URL}/api/v1/purchase-requests`, {
    method: 'POST',
    headers: approver.headers,
    body: JSON.stringify({
      propertyId: 'prop-kmg',
      departmentId: 'dept-kmg-fnb',
      title: 'E2E Self-Approval SoD Guard Test',
      category: 'Food & Beverage',
      neededDate: '2026-12-22',
      justification: 'Verifikasi aturan Segregation of Duties',
      items: [{ name: 'Gelas Espresso Ceramic', qty: 20, uom: 'Pcs', unitPrice: 50000 }],
    }),
  });
  const selfPr = (await selfPrRes.json()).pr;
  if (!selfPrRes.ok || !selfPr?.id) throw new Error('Failed to create E2E PR');

  const selfApprove = await fetch(`${API_URL}/api/v1/purchase-requests/${selfPr.id}/decide`, {
    method: 'POST',
    headers: approver.headers,
    body: JSON.stringify({ decision: 'approved', note: 'Self approve attempt' }),
  });
  if (selfApprove.status !== 403) throw new Error(`Expected 403 for self-approval SoD, got ${selfApprove.status}`);
  console.log('[5/9] Segregation of Duties (Self-Approval Block): HTTP 403 PASS');

  // Finance approves the PR (different actor!), Purchasing creates RFQ, Vendor A quotes, Purchasing awards -> PO -> GR -> Invoice -> Duplicate check -> AP Approve -> Payment!
  const approvePrRes = await fetch(`${API_URL}/api/v1/purchase-requests/${selfPr.id}/decide`, {
    method: 'POST',
    headers: finance.headers,
    body: JSON.stringify({ decision: 'approved', note: 'Approved by independent reviewer' }),
  });
  if (!approvePrRes.ok) throw new Error('Independent PR approval failed');

  const rfqRes = await fetch(`${API_URL}/api/v1/rfqs`, {
    method: 'POST',
    headers: purchasing.headers,
    body: JSON.stringify({ prId: selfPr.id, title: 'E2E RFQ Gelas Espresso', invitedVendorIds: ['vnd-roastery'] }),
  });
  const rfq = (await rfqRes.json()).rfq;
  if (!rfqRes.ok || !rfq?.id) throw new Error('RFQ publish failed');

  // Vendor B not invited -> must get 403!
  const uninvitedQuote = await fetch(`${API_URL}/api/v1/rfqs/${rfq.id}/quotations`, {
    method: 'POST',
    headers: vendorB.headers,
    body: JSON.stringify({ subtotal: 950000, shippingFee: 0, leadTimeDays: 2 }),
  });
  if (uninvitedQuote.status !== 403) throw new Error(`Expected 403 for uninvited vendor quote, got ${uninvitedQuote.status}`);

  // Vendor A submits quotation
  const quoRes = await fetch(`${API_URL}/api/v1/rfqs/${rfq.id}/quotations`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({ subtotal: 950000, shippingFee: 50000, leadTimeDays: 2, paymentTerms: 'NET 14', notes: 'E2E Quote' }),
  });
  const quo = (await quoRes.json()).quotation;
  if (!quoRes.ok || !quo?.id) throw new Error('Vendor quotation failed');

  // Award & Issue PO
  const awardRes = await fetch(`${API_URL}/api/v1/rfqs/${rfq.id}/award`, {
    method: 'POST',
    headers: purchasing.headers,
    body: JSON.stringify({ quotationId: quo.id, awardReason: 'Best E2E price', poType: 'goods' }),
  });
  const po = (await awardRes.json()).purchaseOrder;
  if (!awardRes.ok || !po?.id) throw new Error('Award & PO issuance failed');

  // Vendor A acknowledges PO
  const ackRes = await fetch(`${API_URL}/api/v1/purchase-orders/${po.id}/acknowledge`, {
    method: 'POST',
    headers: vendorA.headers,
  });
  if (!ackRes.ok) throw new Error('PO acknowledge failed');

  // Purchasing records Goods Receipt
  const grRes = await fetch(`${API_URL}/api/v1/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    headers: purchasing.headers,
    body: JSON.stringify({ deliveryNoteNo: `SJ-E2E-${Date.now().toString().slice(-4)}`, receivedValue: 1000000 }),
  });
  const gr = (await grRes.json()).receipt;
  if (!grRes.ok || !gr?.id) throw new Error('Goods Receipt failed');

  // Vendor A submits Invoice + Duplicate detection check (409)
  const invNo = `INV-E2E-${Date.now().toString().slice(-6)}`;
  const invRes = await fetch(`${API_URL}/api/v1/invoices`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({
      poId: po.id,
      invoiceNumber: invNo,
      fakturPajakNo: '010.008-26.99900011',
      subtotal: 1000000,
      ppnRate: 11,
      pphType: 'NONE',
      dueDays: 14,
    }),
  });
  const inv = (await invRes.json()).invoice;
  if (!invRes.ok || inv.match_status !== 'matched') throw new Error(`Invoice 3-way match failed: ${JSON.stringify(inv)}`);

  const dupInvRes = await fetch(`${API_URL}/api/v1/invoices`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({ poId: po.id, invoiceNumber: invNo, subtotal: 1000000, ppnRate: 11 }),
  });
  if (dupInvRes.status !== 409) throw new Error(`Expected 409 duplicate invoice, got ${dupInvRes.status}`);

  // Finance approves AP & posts balanced journal
  const appInvRes = await fetch(`${API_URL}/api/v1/invoices/${inv.id}/approve`, {
    method: 'POST',
    headers: finance.headers,
  });
  if (!appInvRes.ok) throw new Error('Invoice approval failed');

  // Finance confirms Payment
  const payRes = await fetch(`${API_URL}/api/v1/payments`, {
    method: 'POST',
    headers: finance.headers,
    body: JSON.stringify({
      invoiceId: inv.id,
      amount: Number(inv.net_payable),
      bankReference: `E2E-TRF-${Date.now().toString().slice(-5)}`,
    }),
  });
  const pay = (await payRes.json()).payment;
  if (!payRes.ok || !pay?.id) throw new Error('Payment confirmation failed');
  console.log(`[6/9] Full P2P Chain (PR→RFQ→Quote→PO→GR→3-Way Invoice→Dup409→AP→Payment ${pay.payment_number}): PASS`);

  // [7/9] Object Storage Security (Block SVG 415, Block Path Traversal 400, Allow PNG 201)
  const svgRes = await fetch(`${API_URL}/api/v1/attachments`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({
      entityType: 'invoice',
      entityId: inv.id,
      filename: 'xss.svg',
      dataUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
    }),
  });
  if (svgRes.status !== 415) throw new Error(`Expected 415 for SVG upload, got ${svgRes.status}`);

  const travRes = await fetch(`${API_URL}/api/v1/attachments`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({
      entityType: 'invoice',
      entityId: '../etc/passwd',
      filename: 'test.png',
      dataUrl: TINY_PNG,
    }),
  });
  if (travRes.status !== 400) throw new Error(`Expected 400 for path traversal, got ${travRes.status}`);

  const pngRes = await fetch(`${API_URL}/api/v1/attachments`, {
    method: 'POST',
    headers: vendorA.headers,
    body: JSON.stringify({
      entityType: 'invoice',
      entityId: inv.id,
      filename: 'faktur-e2e.png',
      dataUrl: TINY_PNG,
    }),
  });
  const pngJson = await pngRes.json();
  if (!pngRes.ok || !pngJson.url) throw new Error('PNG attachment upload failed');
  const dlRes = await fetch(pngJson.url);
  if (!dlRes.ok) throw new Error('Presigned attachment download failed');
  console.log('[7/9] Neon Object Storage Security (SVG=415, Traversal=400, PNG=201 & Presigned GET=200): PASS');

  // [8/9] PostgreSQL Immutability Trigger Verification + E2E Cleanup
  const pgClient = new pg.Client({ connectionString: dbUrl });
  await pgClient.connect();
  try {
    await pgClient.query('BEGIN');
    await pgClient.query(`SELECT set_config('app.tenant_id', 'tenant-hone-hosp-01', true)`);
    let deleteBlocked = false;
    try {
      await pgClient.query(`DELETE FROM spend_journals WHERE id = 'jrn-2026-0001'`);
    } catch {
      deleteBlocked = true;
    }
    await pgClient.query('ROLLBACK');
    if (!deleteBlocked) throw new Error('Posted journal deletion was NOT blocked by trigger!');
    console.log('[8/9] PostgreSQL Posted Journal Immutability Trigger: DELETE blocked PASS');
  } finally {
    await pgClient.end();
  }

  // [9/9] Neon Realtime Live Audit Feed WebSocket Verification
  const sealRes = await fetch(`${API_URL}/api/v1/realtime/feed`, {
    method: 'POST',
    headers: auditor.headers,
    body: JSON.stringify({}),
  });
  const sealed = await sealRes.json();
  if (!sealRes.ok) throw new Error('Realtime seal failed');
  const rtClient = createRealtimeClient({ url: realtimeUrl, parsers: { ...nodePostgresParsers } });
  const sub = rtClient.subscribe(sealed);
  const rows = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Realtime timeout')), 15000);
    const check = () => {
      const snap = sub.getSnapshot();
      if (snap.status === 'error') {
        clearTimeout(t);
        reject(new Error(snap.error?.message || 'Realtime error'));
      } else if (snap.data && snap.data.length > 0) {
        clearTimeout(t);
        resolve(snap.data);
      }
    };
    sub.onChange(check);
    sub.onStateChange(check);
    check();
  });
  sub.unsubscribe?.();
  rtClient.dispose?.();
  console.log(`[9/9] Neon Realtime Live Audit Feed: received ${rows.length} live rows PASS`);

  console.log('\n=== ALL 9 E2E SECURITY, SOD, RLS & FULL P2P GATES PASSED ===');
  process.exit(0);
}

main().catch((err) => {
  console.error('\nE2E VERIFICATION FAILED:', err);
  process.exit(1);
});
