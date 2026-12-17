import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { Pool, type PoolClient } from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { createRealtime, rawSql } from '@neon/realtime/server';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'node:crypto';
import { z } from 'zod';

// 1. Lakebase Postgres Pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
});
attachDatabasePool(pool);

function getDbNameFromUrl(url?: string): string {
  if (!url) return 'neondb';
  try {
    return new URL(url).pathname.replace(/^\//, '') || 'neondb';
  } catch {
    return 'neondb';
  }
}

// 2. Neon Object Storage (Private bucket)
const BUCKET_NAME = 'uploads';
const s3 = new S3Client({ forcePathStyle: true });

// 3. Neon Realtime (Sealed live queries)
let cachedRealtime: ReturnType<typeof createRealtime> | null = null;
function getRealtime() {
  if (!cachedRealtime) {
    const secret = process.env.NEON_REALTIME_SECRET || process.env.REALTIME_SIGNING_SECRET;
    if (!secret) throw new Error('Realtime signing secret not configured');
    cachedRealtime = createRealtime({
      secret,
      db: getDbNameFromUrl(process.env.DATABASE_URL),
    });
  }
  return cachedRealtime;
}

// 4. Security & Crypto helpers
type SpendRole = 'requester' | 'approver' | 'purchasing' | 'finance' | 'auditor' | 'vendor';
type PphType = 'NONE' | 'PPH23_2' | 'PPH4_2_10' | 'PPH21_2_5';

interface SessionPayload {
  sub: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: SpendRole;
  workspace: 'internal' | 'vendor';
  propertyId: string | null;
  departmentId: string | null;
  vendorId: string | null;
  iat: number;
  exp: number;
}

function getSigningSecret(): string {
  const base =
    process.env.SPEND_SESSION_SECRET ||
    process.env.REALTIME_SIGNING_SECRET ||
    process.env.NEON_REALTIME_SECRET ||
    process.env.DATABASE_URL ||
    'hone-spend-dev-secret';
  return crypto.createHash('sha256').update(`hone-spend-session-v1:${base}`).digest('hex');
}

function encryptBankAccount(plain: string): string {
  const base =
    process.env.SPEND_BANK_ENCRYPTION_KEY ||
    process.env.REALTIME_SIGNING_SECRET ||
    process.env.DATABASE_URL ||
    'hone-spend-dev-bank-key';
  const key = crypto.createHash('sha256').update(`hone-spend-bank-v1:${base}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes256gcm$${iv.toString('hex')}$${tag.toString('hex')}$${enc.toString('hex')}`;
}

function maskBankAccount(plain: string): string {
  const clean = plain.replace(/[^0-9A-Za-z]/g, '');
  return clean.length <= 4 ? '****' : `****${clean.slice(-4)}`;
}

function verifyPin(pin: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload: Omit<SessionPayload, 'iat' | 'exp'>): string {
  const now = Math.floor(Date.now() / 1000);
  const full: SessionPayload = { ...payload, iat: now, exp: now + 12 * 3600 };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(c: Context, allowedRoles?: SpendRole[]): SessionPayload | Response {
  const authHeader = c.req.header('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' }, 401);
  }
  const session = verifyToken(authHeader.slice(7).trim());
  if (!session) {
    return c.json({ error: 'Token sesi tidak valid atau kedaluwarsa.' }, 401);
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return c.json({ error: 'Akses ditolak: peran Anda tidak berwenang melakukan aksi ini.' }, 403);
  }
  return session;
}

// Strict transaction-local PostgreSQL RLS context wrapper
async function withTenantTx<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function writeAudit(
  client: PoolClient,
  auth: SessionPayload,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  metadata: Record<string, unknown> = {}
) {
  const id = `aud-${crypto.randomUUID().slice(0, 12)}`;
  await client.query(
    `INSERT INTO spend_audit_events (
      id, tenant_id, actor_user_id, actor_name, actor_role, action, entity_type, entity_id, summary, metadata
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
    [
      id,
      auth.tenantId,
      auth.sub,
      auth.fullName,
      auth.role,
      action,
      entityType,
      entityId,
      summary,
      JSON.stringify(metadata),
    ]
  );
  await client.query(
    `INSERT INTO spend_realtime_feed (id, tenant_id, actor_role, action, summary)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
    [id, auth.tenantId, auth.role, action, summary]
  );
}

// Rate limiter
const rateMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateMap.get(key);
  if (!entry || entry.resetAt <= now) {
    rateMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getClientIp(c: Context): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'unknown';
}

const ALLOWED_ORIGINS = new Set([
  'https://h-one-spend.vercel.app',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
]);

function resolveAllowedOrigin(origin: string): string {
  if (!origin) return '';
  if (ALLOWED_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/h-one-spend-[a-z0-9-]+\.vercel\.app$/.test(origin)) return origin;
  return '';
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;
const ALLOWED_UPLOAD_MIMES = new Map<string, string>([
  ['application/pdf', 'pdf'],
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
]);
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB

const PPH_RATES: Record<PphType, number> = {
  NONE: 0,
  PPH23_2: 0.02,
  PPH4_2_10: 0.1,
  PPH21_2_5: 0.025,
};

const app = new Hono();

app.use(
  '*',
  cors({
    origin: (origin) => resolveAllowedOrigin(origin),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  })
);

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Cache-Control', 'no-store');
});

app.onError((err, c) => {
  console.error('[HOne Spend API Error]', err instanceof Error ? err.message : err);
  return c.json({ ok: false, error: 'Terjadi kesalahan pada server HOne Spend.' }, 500);
});

// ============================================================================
// Health & Public Diagnostics
// ============================================================================
app.get('/', (c) => c.json({ service: 'HOne Spend API v1', status: 'ok' }));

app.get('/api/v1/health', async (c) => {
  const { rows } = await pool.query(`
    SELECT NOW() AS server_time,
           current_database() AS db_name,
           (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') AS total_tables,
           (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = true) AS rls_tables
  `);
  return c.json({
    ok: true,
    postgres: {
      connected: true,
      database: rows[0]?.db_name,
      serverTime: rows[0]?.server_time,
      totalTables: Number(rows[0]?.total_tables || 0),
      rlsTables: Number(rows[0]?.rls_tables || 0),
    },
    services: {
      objectStorage: Boolean(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID),
      realtime: Boolean(
        (process.env.NEON_REALTIME_URL || process.env.REALTIME_PUBLIC_URL) &&
          (process.env.NEON_REALTIME_SECRET || process.env.REALTIME_SIGNING_SECRET)
      ),
    },
  });
});

// ============================================================================
// Authentication (Internal Personas + External Vendor Portal Accounts)
// ============================================================================
app.post('/api/v1/auth/login', async (c) => {
  const ip = getClientIp(c);
  if (!checkRateLimit(`login:${ip}`, 25, 15 * 60 * 1000)) {
    return c.json({ error: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' }, 429);
  }

  const body = await c.req
    .json<{ email?: string; pin?: string }>()
    .catch(() => ({} as { email?: string; pin?: string }));

  const email = String(body.email || '').trim().toLowerCase();
  const pin = String(body.pin || '').trim();
  if (!email || !/^\d{4,8}$/.test(pin)) {
    return c.json({ error: 'Email dan PIN 4–8 digit wajib diisi.' }, 400);
  }

  const { rows } = await pool.query(
    `SELECT id, tenant_id, email, full_name, role, workspace, property_id, department_id, vendor_id, pin_hash, is_active
     FROM spend_users
     WHERE LOWER(email) = $1
     LIMIT 1`,
    [email]
  );

  const user = rows[0];
  if (!user || !user.is_active || !verifyPin(pin, user.pin_hash)) {
    return c.json({ error: 'Email atau PIN tidak valid.' }, 401);
  }

  const token = signToken({
    sub: user.id,
    tenantId: user.tenant_id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    workspace: user.workspace,
    propertyId: user.property_id,
    departmentId: user.department_id,
    vendorId: user.vendor_id,
  });

  return c.json({
    ok: true,
    token,
    user: {
      id: user.id,
      tenantId: user.tenant_id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      workspace: user.workspace,
      propertyId: user.property_id,
      departmentId: user.department_id,
      vendorId: user.vendor_id,
    },
  });
});

app.get('/api/v1/auth/me', (c) => {
  const auth = requireAuth(c);
  if (auth instanceof Response) return auth;
  return c.json({
    ok: true,
    user: {
      id: auth.sub,
      tenantId: auth.tenantId,
      email: auth.email,
      fullName: auth.fullName,
      role: auth.role,
      workspace: auth.workspace,
      propertyId: auth.propertyId,
      departmentId: auth.departmentId,
      vendorId: auth.vendorId,
    },
  });
});

// ============================================================================
// Scoped Bootstrap Snapshot (Strict Internal vs External Vendor Isolation!)
// ============================================================================
app.get('/api/v1/bootstrap', async (c) => {
  const auth = requireAuth(c);
  if (auth instanceof Response) return auth;

  const data = await withTenantTx(auth.tenantId, async (client) => {
    const props = (await client.query(`SELECT * FROM spend_properties ORDER BY code ASC`)).rows;

    if (auth.workspace === 'vendor' && auth.vendorId) {
      // STRICT VENDOR ISOLATION: only own profile, invited RFQs, own quotations, own POs, own GRs, own invoices, own payments
      const vendors = (
        await client.query(
          `SELECT id, code, name, category, npwp, email, phone, city, status,
                  bank_name, bank_holder, bank_account_masked, bank_verified, bank_verified_by, sla_score, contract_end_date
           FROM spend_vendors WHERE id = $1`,
          [auth.vendorId]
        )
      ).rows;

      const rfqs = (
        await client.query(
          `SELECT * FROM spend_rfqs WHERE invited_vendor_ids ? $1 ORDER BY created_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      const quotations = (
        await client.query(
          `SELECT * FROM spend_quotations WHERE vendor_id = $1 ORDER BY submitted_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      const purchaseOrders = (
        await client.query(
          `SELECT * FROM spend_purchase_orders WHERE vendor_id = $1 ORDER BY created_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      const goodsReceipts = (
        await client.query(
          `SELECT * FROM spend_goods_receipts WHERE vendor_id = $1 ORDER BY received_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      const invoices = (
        await client.query(
          `SELECT * FROM spend_invoices WHERE vendor_id = $1 ORDER BY created_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      const payments = (
        await client.query(
          `SELECT * FROM spend_payments WHERE vendor_id = $1 ORDER BY created_at DESC`,
          [auth.vendorId]
        )
      ).rows;

      return {
        workspace: 'vendor',
        properties: props,
        departments: [],
        vendors,
        budgets: [],
        purchaseRequests: [],
        rfqs,
        quotations,
        purchaseOrders,
        goodsReceipts,
        invoices,
        payments,
        journals: [],
        auditEvents: [],
      };
    }

    // Internal Workspace (NEVER return bank_account_encrypted!)
    const [
      departments,
      vendors,
      budgets,
      purchaseRequests,
      rfqs,
      quotations,
      purchaseOrders,
      goodsReceipts,
      invoices,
      payments,
      journals,
      auditEvents,
    ] = await Promise.all([
      client.query(`SELECT * FROM spend_departments ORDER BY code ASC`),
      client.query(
        `SELECT id, code, name, category, npwp, email, phone, city, status,
                bank_name, bank_holder, bank_account_masked, bank_verified, bank_verified_by, sla_score, contract_end_date
         FROM spend_vendors ORDER BY code ASC`
      ),
      client.query(`SELECT * FROM spend_budgets ORDER BY property_id, category ASC`),
      client.query(`SELECT * FROM spend_purchase_requests ORDER BY created_at DESC LIMIT 60`),
      client.query(`SELECT * FROM spend_rfqs ORDER BY created_at DESC LIMIT 40`),
      client.query(`SELECT * FROM spend_quotations ORDER BY submitted_at DESC LIMIT 80`),
      client.query(`SELECT * FROM spend_purchase_orders ORDER BY created_at DESC LIMIT 60`),
      client.query(`SELECT * FROM spend_goods_receipts ORDER BY received_at DESC LIMIT 60`),
      client.query(`SELECT * FROM spend_invoices ORDER BY created_at DESC LIMIT 60`),
      client.query(`SELECT * FROM spend_payments ORDER BY created_at DESC LIMIT 60`),
      // Journals are immutable, so one whose invoice or payment no longer exists (a cleaned-up test run) can never be removed.
      // Hide it from the audit view instead; journals from other sources are always shown.
      client.query(
        `SELECT * FROM spend_journals j
         WHERE j.source_type NOT IN ('invoice', 'payment')
            OR (j.source_type = 'invoice' AND EXISTS (SELECT 1 FROM spend_invoices i WHERE i.id = j.source_id))
            OR (j.source_type = 'payment' AND EXISTS (SELECT 1 FROM spend_payments p WHERE p.id = j.source_id))
         ORDER BY j.created_at DESC LIMIT 60`
      ),
      client.query(`SELECT * FROM spend_audit_events ORDER BY occurred_at DESC LIMIT 100`),
    ]);

    return {
      workspace: 'internal',
      properties: props,
      departments: departments.rows,
      vendors: vendors.rows,
      budgets: budgets.rows,
      purchaseRequests: purchaseRequests.rows,
      rfqs: rfqs.rows,
      quotations: quotations.rows,
      purchaseOrders: purchaseOrders.rows,
      goodsReceipts: goodsReceipts.rows,
      invoices: invoices.rows,
      payments: payments.rows,
      journals: journals.rows,
      auditEvents: auditEvents.rows,
    };
  });

  return c.json({ ok: true, data });
});

// ============================================================================
// Vendor Registration & Maker-Checker Bank Verification
// ============================================================================
const createVendorSchema = z.object({
  name: z.string().min(3).max(120),
  category: z.string().min(2).max(60),
  npwp: z.string().min(10).max(32),
  email: z.string().email(),
  phone: z.string().min(6).max(30),
  city: z.string().min(2).max(60),
  bankName: z.string().min(2).max(60),
  bankHolder: z.string().min(2).max(120),
  bankAccountNumber: z.string().min(6).max(32),
});

app.post('/api/v1/vendors', async (c) => {
  const auth = requireAuth(c, ['purchasing', 'finance', 'approver']);
  if (auth instanceof Response) return auth;

  const parsed = createVendorSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Data vendor tidak valid.', details: parsed.error.flatten() }, 400);
  }
  const v = parsed.data;

  const created = await withTenantTx(auth.tenantId, async (client) => {
    const id = `vnd-${crypto.randomUUID().slice(0, 8)}`;
    const code = `VND-${String(Math.floor(100 + Math.random() * 899))}`;
    const masked = maskBankAccount(v.bankAccountNumber);
    const encrypted = encryptBankAccount(v.bankAccountNumber);

    const { rows } = await client.query(
      `INSERT INTO spend_vendors (
        id, tenant_id, code, name, category, npwp, email, phone, city, status,
        bank_name, bank_holder, bank_account_masked, bank_account_encrypted, bank_verified
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'under_review',$10,$11,$12,$13,false)
      RETURNING id, code, name, category, npwp, email, phone, city, status, bank_name, bank_holder, bank_account_masked, bank_verified`,
      [id, auth.tenantId, code, v.name, v.category, v.npwp, v.email, v.phone, v.city, v.bankName, v.bankHolder, masked, encrypted]
    );

    await writeAudit(
      client,
      auth,
      'vendor.registered',
      'vendor',
      id,
      `Mendaftarkan vendor ${v.name} (${code}) dengan rekening terenkripsi (${masked}) — menunggu verifikasi Finance`
    );
    return rows[0];
  });

  return c.json({ ok: true, vendor: created }, 201);
});

app.post('/api/v1/vendors/:id/verify', async (c) => {
  const auth = requireAuth(c, ['finance']);
  if (auth instanceof Response) return auth;

  const vendorId = c.req.param('id');
  if (!VALID_ID_RE.test(vendorId)) return c.json({ error: 'ID vendor tidak valid.' }, 400);

  const body = await c.req
    .json<{ status?: 'approved' | 'rejected' | 'suspended'; verifyBank?: boolean }>()
    .catch(() => ({} as { status?: 'approved' | 'rejected' | 'suspended'; verifyBank?: boolean }));

  const nextStatus = body.status || 'approved';
  const verifyBank = body.verifyBank !== false;

  const updated = await withTenantTx(auth.tenantId, async (client) => {
    const { rows } = await client.query(
      `UPDATE spend_vendors
       SET status = $1,
           bank_verified = $2,
           bank_verified_by = CASE WHEN $2 THEN $3 ELSE bank_verified_by END,
           bank_verified_at = CASE WHEN $2 THEN now() ELSE bank_verified_at END
       WHERE id = $4
       RETURNING id, code, name, status, bank_verified, bank_verified_by`,
      [nextStatus, verifyBank, auth.fullName, vendorId]
    );
    if (!rows[0]) return null;

    await writeAudit(
      client,
      auth,
      'vendor.verified',
      'vendor',
      vendorId,
      `Verifikasi vendor ${rows[0].name}: status=${nextStatus}, bank_verified=${verifyBank}`
    );
    return rows[0];
  });

  if (!updated) return c.json({ error: 'Vendor tidak ditemukan.' }, 404);
  return c.json({ ok: true, vendor: updated });
});

// ============================================================================
// Purchase Requests (PR) & Segregation of Duties Approval
// ============================================================================
const createPrSchema = z.object({
  propertyId: z.string().regex(VALID_ID_RE),
  departmentId: z.string().regex(VALID_ID_RE),
  budgetId: z.string().regex(VALID_ID_RE).optional(),
  title: z.string().min(4).max(160),
  category: z.string().min(2).max(60),
  neededDate: z.string().min(8).max(20),
  isEmergency: z.boolean().optional(),
  justification: z.string().min(5).max(500),
  items: z
    .array(
      z.object({
        name: z.string().min(2).max(140),
        qty: z.number().positive(),
        uom: z.string().min(1).max(20),
        unitPrice: z.number().nonnegative(),
      })
    )
    .min(1),
});

app.post('/api/v1/purchase-requests', async (c) => {
  const auth = requireAuth(c, ['requester', 'purchasing', 'approver']);
  if (auth instanceof Response) return auth;

  const parsed = createPrSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: 'Data PR tidak valid.', details: parsed.error.flatten() }, 400);
  }
  const p = parsed.data;
  const computedItems = p.items.map((it) => ({
    ...it,
    lineTotal: Math.round(it.qty * it.unitPrice),
  }));
  const estimatedTotal = computedItems.reduce((sum, it) => sum + it.lineTotal, 0);

  const created = await withTenantTx(auth.tenantId, async (client) => {
    const id = `pr-${crypto.randomUUID().slice(0, 8)}`;
    const prNumber = `PR-${p.propertyId.slice(-3).toUpperCase()}-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;

    // Find matching budget automatically if not specified
    let budgetId = p.budgetId ?? null;
    if (!budgetId) {
      const bRes = await client.query(
        `SELECT id FROM spend_budgets WHERE property_id = $1 AND department_id = $2 LIMIT 1`,
        [p.propertyId, p.departmentId]
      );
      budgetId = bRes.rows[0]?.id ?? null;
    }

    const { rows } = await client.query(
      `INSERT INTO spend_purchase_requests (
        id, tenant_id, pr_number, property_id, department_id, budget_id,
        requester_user_id, requester_name, title, category, needed_date, is_emergency,
        justification, items, estimated_total, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,'pending_approval')
      RETURNING *`,
      [
        id,
        auth.tenantId,
        prNumber,
        p.propertyId,
        p.departmentId,
        budgetId,
        auth.sub,
        auth.fullName,
        p.title,
        p.category,
        p.neededDate,
        Boolean(p.isEmergency),
        p.justification,
        JSON.stringify(computedItems),
        estimatedTotal,
      ]
    );

    await writeAudit(
      client,
      auth,
      'pr.submitted',
      'purchase_request',
      id,
      `Mengajukan ${prNumber} (${p.title}) estimasi Rp${estimatedTotal.toLocaleString('id-ID')}`
    );
    return rows[0];
  });

  return c.json({ ok: true, pr: created }, 201);
});

app.post('/api/v1/purchase-requests/:id/decide', async (c) => {
  const auth = requireAuth(c, ['approver', 'finance']);
  if (auth instanceof Response) return auth;

  const prId = c.req.param('id');
  if (!VALID_ID_RE.test(prId)) return c.json({ error: 'ID PR tidak valid.' }, 400);

  const body = await c.req
    .json<{ decision?: 'approved' | 'returned' | 'rejected'; note?: string }>()
    .catch(() => ({} as { decision?: 'approved' | 'returned' | 'rejected'; note?: string }));

  const decision = body.decision;
  if (!decision || !['approved', 'returned', 'rejected'].includes(decision)) {
    return c.json({ error: 'Keputusan harus approved, returned, atau rejected.' }, 400);
  }

  try {
    const updated = await withTenantTx(auth.tenantId, async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT * FROM spend_purchase_requests WHERE id = $1 FOR UPDATE`,
        [prId]
      );
      const pr = existingRows[0];
      if (!pr) throw new Error('NOT_FOUND');

      // MANDATORY SEGREGATION OF DUTIES (SoD): Requester cannot approve own PR!
      if (pr.requester_user_id === auth.sub) {
        throw new Error('SOD_SELF_APPROVAL');
      }
      if (pr.status !== 'pending_approval') {
        throw new Error('INVALID_STATE');
      }

      // Reserve budget atomically upon approval
      if (decision === 'approved' && pr.budget_id) {
        await client.query(
          `UPDATE spend_budgets
           SET pr_reserved_amount = pr_reserved_amount + $1, updated_at = now()
           WHERE id = $2`,
          [Number(pr.estimated_total), pr.budget_id]
        );
      }

      const { rows } = await client.query(
        `UPDATE spend_purchase_requests
         SET status = $1,
             approved_by_user_id = $2,
             approved_by_name = $3,
             approval_note = $4,
             approved_at = now(),
             updated_at = now()
         WHERE id = $5
         RETURNING *`,
        [decision, auth.sub, auth.fullName, String(body.note || '').slice(0, 300), prId]
      );

      await writeAudit(
        client,
        auth,
        `pr.${decision}`,
        'purchase_request',
        prId,
        `${decision.toUpperCase()} ${pr.pr_number} — ${body.note || 'Tanpa catatan'}`
      );
      return rows[0];
    });

    return c.json({ ok: true, pr: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NOT_FOUND') return c.json({ error: 'PR tidak ditemukan.' }, 404);
    if (msg === 'SOD_SELF_APPROVAL') {
      return c.json(
        { error: 'Pelanggaran Segregation of Duties (SoD): Pemohon tidak dapat menyetujui PR miliknya sendiri.' },
        403
      );
    }
    if (msg === 'INVALID_STATE') return c.json({ error: 'Status PR tidak dalam antrean persetujuan.' }, 409);
    throw err;
  }
});

// ============================================================================
// RFQ, Vendor Portal Quotations & Award -> PO Issuance (Budget Conversion)
// ============================================================================
app.post('/api/v1/rfqs', async (c) => {
  const auth = requireAuth(c, ['purchasing']);
  if (auth instanceof Response) return auth;

  const body = await c.req
    .json<{ prId?: string; title?: string; invitedVendorIds?: string[]; deadlineDays?: number }>()
    .catch(() => ({} as { prId?: string; title?: string; invitedVendorIds?: string[]; deadlineDays?: number }));

  if (!body.prId || !VALID_ID_RE.test(body.prId) || !Array.isArray(body.invitedVendorIds) || body.invitedVendorIds.length === 0) {
    return c.json({ error: 'PR dan minimal 1 vendor undangan wajib dipilih.' }, 400);
  }

  const created = await withTenantTx(auth.tenantId, async (client) => {
    const { rows: prRows } = await client.query(`SELECT * FROM spend_purchase_requests WHERE id = $1`, [body.prId]);
    const pr = prRows[0];
    if (!pr || (pr.status !== 'approved' && pr.status !== 'sourcing')) {
      throw new Error('PR_NOT_APPROVED');
    }

    const id = `rfq-${crypto.randomUUID().slice(0, 8)}`;
    const rfqNumber = `RFQ-${pr.property_id.slice(-3).toUpperCase()}-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const deadlineDays = Math.min(30, Math.max(1, Number(body.deadlineDays || 5)));

    const { rows } = await client.query(
      `INSERT INTO spend_rfqs (
        id, tenant_id, rfq_number, pr_id, property_id, title,
        invited_vendor_ids, items, deadline, status, created_by_user_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,now() + ($9 || ' days')::interval,'published',$10)
      RETURNING *`,
      [
        id,
        auth.tenantId,
        rfqNumber,
        pr.id,
        pr.property_id,
        String(body.title || `RFQ — ${pr.title}`).slice(0, 160),
        JSON.stringify(body.invitedVendorIds),
        JSON.stringify(pr.items),
        String(deadlineDays),
        auth.sub,
      ]
    );

    await client.query(`UPDATE spend_purchase_requests SET status = 'sourcing', updated_at = now() WHERE id = $1`, [pr.id]);
    await writeAudit(
      client,
      auth,
      'rfq.published',
      'rfq',
      id,
      `Menerbitkan ${rfqNumber} untuk ${body.invitedVendorIds.length} vendor`
    );
    return rows[0];
  }).catch((err) => {
    if (err instanceof Error && err.message === 'PR_NOT_APPROVED') return null;
    throw err;
  });

  if (!created) return c.json({ error: 'PR harus berstatus Approved sebelum membuat RFQ.' }, 409);
  return c.json({ ok: true, rfq: created }, 201);
});

app.post('/api/v1/rfqs/:id/quotations', async (c) => {
  const auth = requireAuth(c, ['vendor']);
  if (auth instanceof Response) return auth;
  if (!auth.vendorId) return c.json({ error: 'Akun vendor tidak valid.' }, 403);

  const rfqId = c.req.param('id');
  if (!VALID_ID_RE.test(rfqId)) return c.json({ error: 'ID RFQ tidak valid.' }, 400);

  const body = await c.req
    .json<{ subtotal?: number; shippingFee?: number; leadTimeDays?: number; paymentTerms?: string; notes?: string }>()
    .catch(() => ({} as { subtotal?: number; shippingFee?: number; leadTimeDays?: number; paymentTerms?: string; notes?: string }));

  const subtotal = Math.round(Number(body.subtotal || 0));
  const shippingFee = Math.max(0, Math.round(Number(body.shippingFee || 0)));
  if (subtotal <= 0) return c.json({ error: 'Nominal penawaran harus lebih besar dari 0.' }, 400);

  try {
    const quotation = await withTenantTx(auth.tenantId, async (client) => {
      const { rows: rfqRows } = await client.query(`SELECT * FROM spend_rfqs WHERE id = $1`, [rfqId]);
      const rfq = rfqRows[0];
      if (!rfq) throw new Error('RFQ_NOT_FOUND');
      if (rfq.status !== 'published') throw new Error('RFQ_CLOSED');

      const invited: string[] = Array.isArray(rfq.invited_vendor_ids) ? rfq.invited_vendor_ids : [];
      if (!invited.includes(auth.vendorId!)) throw new Error('VENDOR_NOT_INVITED');

      const { rows: vRows } = await client.query(`SELECT name FROM spend_vendors WHERE id = $1`, [auth.vendorId]);
      const vendorName = vRows[0]?.name || auth.fullName;

      // Append-only versioned quotation
      const { rows: verRows } = await client.query(
        `SELECT COALESCE(MAX(version), 0) AS max_ver FROM spend_quotations WHERE rfq_id = $1 AND vendor_id = $2`,
        [rfqId, auth.vendorId]
      );
      const nextVersion = Number(verRows[0]?.max_ver || 0) + 1;
      const ppnAmount = Math.round((subtotal + shippingFee) * 0.11);
      const totalAmount = subtotal + shippingFee + ppnAmount;
      const id = `quo-${crypto.randomUUID().slice(0, 8)}`;

      const { rows } = await client.query(
        `INSERT INTO spend_quotations (
          id, tenant_id, rfq_id, vendor_id, vendor_name, version, items,
          subtotal, shipping_fee, ppn_amount, total_amount, lead_time_days, payment_terms, notes, status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,'submitted')
        RETURNING *`,
        [
          id,
          auth.tenantId,
          rfqId,
          auth.vendorId,
          vendorName,
          nextVersion,
          JSON.stringify(rfq.items),
          subtotal,
          shippingFee,
          ppnAmount,
          totalAmount,
          Math.max(1, Number(body.leadTimeDays || 3)),
          String(body.paymentTerms || 'NET 14').slice(0, 32),
          String(body.notes || '').slice(0, 300),
        ]
      );

      await writeAudit(
        client,
        auth,
        'quotation.submitted',
        'quotation',
        id,
        `Vendor ${vendorName} mengajukan penawaran v${nextVersion} untuk ${rfq.rfq_number} senilai Rp${totalAmount.toLocaleString('id-ID')}`
      );
      return rows[0];
    });

    return c.json({ ok: true, quotation }, 201);
  } catch (err) {
    const m = err instanceof Error ? err.message : '';
    if (m === 'RFQ_NOT_FOUND') return c.json({ error: 'RFQ tidak ditemukan.' }, 404);
    if (m === 'RFQ_CLOSED') return c.json({ error: 'RFQ sudah ditutup atau telah dimenangkan.' }, 409);
    if (m === 'VENDOR_NOT_INVITED') return c.json({ error: 'Akses ditolak: vendor Anda tidak diundang pada RFQ ini.' }, 403);
    throw err;
  }
});

app.post('/api/v1/rfqs/:id/award', async (c) => {
  const auth = requireAuth(c, ['purchasing', 'approver']);
  if (auth instanceof Response) return auth;

  const rfqId = c.req.param('id');
  const body = await c.req
    .json<{ quotationId?: string; awardReason?: string; poType?: 'goods' | 'service' }>()
    .catch(() => ({} as { quotationId?: string; awardReason?: string; poType?: 'goods' | 'service' }));

  if (!body.quotationId || !body.awardReason?.trim()) {
    return c.json({ error: 'Pilih penawaran pemenang dan isi alasan pemilihan vendor.' }, 400);
  }

  const result = await withTenantTx(auth.tenantId, async (client) => {
    const { rows: rfqRows } = await client.query(`SELECT * FROM spend_rfqs WHERE id = $1 FOR UPDATE`, [rfqId]);
    const rfq = rfqRows[0];
    if (!rfq || rfq.status !== 'published') return null;

    const { rows: quoRows } = await client.query(
      `SELECT * FROM spend_quotations WHERE id = $1 AND rfq_id = $2`,
      [body.quotationId, rfqId]
    );
    const quo = quoRows[0];
    if (!quo) return null;

    const { rows: prRows } = await client.query(`SELECT * FROM spend_purchase_requests WHERE id = $1`, [rfq.pr_id]);
    const pr = prRows[0];

    await client.query(`UPDATE spend_quotations SET status = 'not_selected' WHERE rfq_id = $1 AND id <> $2`, [rfqId, quo.id]);
    await client.query(`UPDATE spend_quotations SET status = 'awarded' WHERE id = $1`, [quo.id]);
    await client.query(
      `UPDATE spend_rfqs SET status = 'awarded', awarded_quotation_id = $1, award_reason = $2 WHERE id = $3`,
      [quo.id, body.awardReason!.trim().slice(0, 300), rfqId]
    );

    // Issue Purchase Order automatically
    const poId = `po-${crypto.randomUUID().slice(0, 8)}`;
    const poNumber = `PO-${rfq.property_id.slice(-3).toUpperCase()}-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const subtotal = Number(quo.subtotal) + Number(quo.shipping_fee);
    const ppnAmount = Number(quo.ppn_amount);
    const totalAmount = Number(quo.total_amount);

    const { rows: poRows } = await client.query(
      `INSERT INTO spend_purchase_orders (
        id, tenant_id, po_number, pr_id, rfq_id, quotation_id, property_id, department_id, budget_id,
        vendor_id, vendor_name, po_type, items, subtotal, ppn_rate, ppn_amount, total_amount,
        payment_terms, status, issued_by_user_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,11.00,$15,$16,$17,'issued',$18)
      RETURNING *`,
      [
        poId,
        auth.tenantId,
        poNumber,
        pr?.id ?? null,
        rfqId,
        quo.id,
        rfq.property_id,
        pr?.department_id ?? 'dept-kmg-fnb',
        pr?.budget_id ?? null,
        quo.vendor_id,
        quo.vendor_name,
        body.poType || 'goods',
        JSON.stringify(quo.items),
        subtotal,
        ppnAmount,
        totalAmount,
        quo.payment_terms,
        auth.sub,
      ]
    );

    if (pr) {
      await client.query(`UPDATE spend_purchase_requests SET status = 'ordered', updated_at = now() WHERE id = $1`, [pr.id]);
      // Convert PR reservation -> PO commitment atomically (ZERO double-counting!)
      if (pr.budget_id) {
        await client.query(
          `UPDATE spend_budgets
           SET pr_reserved_amount = GREATEST(0, pr_reserved_amount - $1),
               po_committed_amount = po_committed_amount + $2,
               updated_at = now()
           WHERE id = $3`,
          [Number(pr.estimated_total), subtotal, pr.budget_id]
        );
      }
    }

    await writeAudit(
      client,
      auth,
      'po.issued',
      'purchase_order',
      poId,
      `Award ${rfq.rfq_number} ke ${quo.vendor_name} & terbitkan ${poNumber} (${body.awardReason!.trim()})`
    );
    return poRows[0];
  });

  if (!result) return c.json({ error: 'RFQ atau penawaran tidak valid untuk award.' }, 409);
  return c.json({ ok: true, purchaseOrder: result }, 201);
});

// ============================================================================
// PO Acknowledge (Vendor) & Goods Receipt / Service Entry (Internal)
// ============================================================================
app.post('/api/v1/purchase-orders/:id/acknowledge', async (c) => {
  const auth = requireAuth(c, ['vendor']);
  if (auth instanceof Response) return auth;

  const poId = c.req.param('id');
  const updated = await withTenantTx(auth.tenantId, async (client) => {
    const { rows: poRows } = await client.query(`SELECT * FROM spend_purchase_orders WHERE id = $1`, [poId]);
    const po = poRows[0];
    if (!po) return { err: 404 as const };
    if (po.vendor_id !== auth.vendorId) return { err: 403 as const };

    const { rows } = await client.query(
      `UPDATE spend_purchase_orders
       SET status = 'acknowledged', acknowledged_at = now(), updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [poId]
    );
    await writeAudit(client, auth, 'po.acknowledged', 'purchase_order', poId, `Vendor mengonfirmasi ${po.po_number}`);
    return { po: rows[0] };
  });

  if ('err' in updated) {
    return c.json(
      { error: updated.err === 403 ? 'Isolasi Vendor: PO ini milik vendor lain.' : 'PO tidak ditemukan.' },
      updated.err
    );
  }
  return c.json({ ok: true, purchaseOrder: updated.po });
});

app.post('/api/v1/purchase-orders/:id/receive', async (c) => {
  const auth = requireAuth(c, ['purchasing', 'requester']);
  if (auth instanceof Response) return auth;

  const poId = c.req.param('id');
  const body = await c.req
    .json<{ deliveryNoteNo?: string; receivedValue?: number; discrepancyNote?: string }>()
    .catch(() => ({} as { deliveryNoteNo?: string; receivedValue?: number; discrepancyNote?: string }));

  if (!body.deliveryNoteNo?.trim()) {
    return c.json({ error: 'Nomor Surat Jalan / BAST wajib diisi.' }, 400);
  }

  const receipt = await withTenantTx(auth.tenantId, async (client) => {
    const { rows: poRows } = await client.query(`SELECT * FROM spend_purchase_orders WHERE id = $1 FOR UPDATE`, [poId]);
    const po = poRows[0];
    if (!po) return null;

    const recVal = Math.min(Number(po.subtotal), Math.max(1, Math.round(Number(body.receivedValue || po.subtotal))));
    const grId = `gr-${crypto.randomUUID().slice(0, 8)}`;
    const prefix = po.po_type === 'service' ? 'SE' : 'GR';
    const grNumber = `${prefix}-${po.property_id.slice(-3).toUpperCase()}-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const nextPoStatus = recVal >= Number(po.subtotal) ? 'received' : 'partially_received';

    const { rows } = await client.query(
      `INSERT INTO spend_goods_receipts (
        id, tenant_id, gr_number, po_id, vendor_id, receipt_type, delivery_note_no,
        received_items, received_value, discrepancy_note, received_by_user_id, received_by_name
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)
      RETURNING *`,
      [
        grId,
        auth.tenantId,
        grNumber,
        po.id,
        po.vendor_id,
        po.po_type === 'service' ? 'service_entry' : 'goods_receipt',
        body.deliveryNoteNo!.trim().slice(0, 60),
        JSON.stringify(po.items),
        recVal,
        String(body.discrepancyNote || '').slice(0, 300),
        auth.sub,
        auth.fullName,
      ]
    );

    await client.query(`UPDATE spend_purchase_orders SET status = $1, updated_at = now() WHERE id = $2`, [
      nextPoStatus,
      po.id,
    ]);

    await writeAudit(
      client,
      auth,
      'receipt.confirmed',
      'goods_receipt',
      grId,
      `Konfirmasi ${grNumber} (${body.deliveryNoteNo!.trim()}) untuk ${po.po_number} senilai Rp${recVal.toLocaleString('id-ID')}`
    );
    return rows[0];
  });

  if (!receipt) return c.json({ error: 'PO tidak ditemukan.' }, 404);
  return c.json({ ok: true, receipt }, 201);
});

// ============================================================================
// Vendor Invoice Submission, 3-Way Match, Indonesian Tax (PPN+PPh) & AP Approval
// ============================================================================
app.post('/api/v1/invoices', async (c) => {
  const auth = requireAuth(c, ['vendor', 'finance']);
  if (auth instanceof Response) return auth;

  const body = await c.req
    .json<{
      poId?: string;
      invoiceNumber?: string;
      fakturPajakNo?: string;
      subtotal?: number;
      ppnRate?: number;
      pphType?: PphType;
      dueDays?: number;
      attachmentKey?: string;
    }>()
    .catch(() => ({} as Record<string, unknown>));

  const poId = String(body.poId || '').trim();
  const invoiceNumber = String(body.invoiceNumber || '').trim();
  if (!poId || !invoiceNumber) {
    return c.json({ error: 'PO dan Nomor Invoice wajib diisi.' }, 400);
  }

  try {
    const created = await withTenantTx(auth.tenantId, async (client) => {
      const { rows: poRows } = await client.query(`SELECT * FROM spend_purchase_orders WHERE id = $1`, [poId]);
      const po = poRows[0];
      if (!po) throw new Error('PO_NOT_FOUND');

      if (auth.role === 'vendor' && po.vendor_id !== auth.vendorId) {
        throw new Error('VENDOR_ISOLATION');
      }

      // Duplicate Invoice Detection
      const dupCheck = await client.query(
        `SELECT id FROM spend_invoices WHERE vendor_id = $1 AND lower(invoice_number) = lower($2) AND status <> 'void'`,
        [po.vendor_id, invoiceNumber]
      );
      if (dupCheck.rows.length > 0) throw new Error('DUPLICATE_INVOICE');

      // Lookup latest Goods Receipt / Service Entry for 3-Way Match
      const grRes = await client.query(
        `SELECT id, received_value FROM spend_goods_receipts WHERE po_id = $1 ORDER BY received_at DESC LIMIT 1`,
        [po.id]
      );
      const gr = grRes.rows[0] ?? null;

      const subtotal = Math.round(Number(body.subtotal || po.subtotal));
      const ppnRate = Math.min(15, Math.max(0, Number(body.ppnRate ?? po.ppn_rate ?? 11)));
      const pphType: PphType = (['NONE', 'PPH23_2', 'PPH4_2_10', 'PPH21_2_5'].includes(String(body.pphType))
        ? String(body.pphType)
        : po.po_type === 'service'
        ? 'PPH23_2'
        : 'NONE') as PphType;

      const ppnAmount = Math.round((subtotal * ppnRate) / 100);
      const pphAmount = Math.round(subtotal * (PPH_RATES[pphType] ?? 0));
      const grossAmount = subtotal + ppnAmount;
      const netPayable = Math.max(0, grossAmount - pphAmount);

      // 3-Way Match evaluation
      let matchStatus: 'matched' | 'price_variance' | 'qty_variance' | 'missing_receipt' = 'matched';
      let varianceAmount = 0;
      if (!gr) {
        matchStatus = 'missing_receipt';
        varianceAmount = subtotal;
      } else {
        const refVal = Number(gr.received_value);
        varianceAmount = subtotal - refVal;
        const tol = Math.max(1000, Math.round(Number(po.subtotal) * 0.005));
        if (Math.abs(varianceAmount) > tol) {
          matchStatus = refVal < Number(po.subtotal) ? 'qty_variance' : 'price_variance';
        }
      }

      const status = matchStatus === 'matched' ? 'submitted' : 'exception';
      const dueDays = Math.min(90, Math.max(1, Number(body.dueDays || 14)));
      const id = `inv-${crypto.randomUUID().slice(0, 8)}`;

      const { rows } = await client.query(
        `INSERT INTO spend_invoices (
          id, tenant_id, invoice_number, faktur_pajak_no, po_id, gr_id, property_id,
          vendor_id, vendor_name, invoice_date, due_date,
          subtotal, ppn_rate, ppn_amount, pph_type, pph_amount, gross_amount, net_payable, paid_amount,
          match_type, match_status, variance_amount, status, attachment_key, submitted_by_user_id
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_DATE,CURRENT_DATE + ($10 || ' days')::interval,
          $11,$12,$13,$14,$15,$16,$17,0,'3-way',$18,$19,$20,$21,$22
        ) RETURNING *`,
        [
          id,
          auth.tenantId,
          invoiceNumber.slice(0, 60),
          String(body.fakturPajakNo || '').slice(0, 40),
          po.id,
          gr?.id ?? null,
          po.property_id,
          po.vendor_id,
          po.vendor_name,
          String(dueDays),
          subtotal,
          ppnRate,
          ppnAmount,
          pphType,
          pphAmount,
          grossAmount,
          netPayable,
          matchStatus,
          varianceAmount,
          status,
          body.attachmentKey ? String(body.attachmentKey).slice(0, 200) : null,
          auth.sub,
        ]
      );

      await writeAudit(
        client,
        auth,
        'invoice.submitted',
        'invoice',
        id,
        `Submit invoice ${invoiceNumber} (${po.po_number}) • Match: ${matchStatus} • Net Payable Rp${netPayable.toLocaleString('id-ID')}`
      );
      return rows[0];
    });

    return c.json({ ok: true, invoice: created }, 201);
  } catch (err) {
    const m = err instanceof Error ? err.message : '';
    if (m === 'PO_NOT_FOUND') return c.json({ error: 'PO tidak ditemukan.' }, 404);
    if (m === 'VENDOR_ISOLATION') return c.json({ error: 'Isolasi Vendor: PO ini milik vendor lain.' }, 403);
    if (m === 'DUPLICATE_INVOICE') {
      return c.json({ error: 'Duplicate Invoice Detection: Nomor invoice ini sudah pernah diajukan untuk vendor yang sama.' }, 409);
    }
    throw err;
  }
});

app.post('/api/v1/invoices/:id/approve', async (c) => {
  const auth = requireAuth(c, ['finance']);
  if (auth instanceof Response) return auth;

  const invoiceId = c.req.param('id');
  const updated = await withTenantTx(auth.tenantId, async (client) => {
    const { rows: invRows } = await client.query(`SELECT * FROM spend_invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
    const inv = invRows[0];
    if (!inv || (inv.status !== 'submitted' && inv.status !== 'exception')) return null;

    const { rows } = await client.query(
      `UPDATE spend_invoices
       SET status = 'approved', approved_by_user_id = $1, approved_at = now(), updated_at = now()
       WHERE id = $2
       RETURNING *`,
      [auth.sub, invoiceId]
    );

    // Convert PO Commitment -> Actual Budget Spent (anti double-counting!)
    const { rows: poRows } = await client.query(`SELECT budget_id, subtotal FROM spend_purchase_orders WHERE id = $1`, [inv.po_id]);
    const po = poRows[0];
    if (po?.budget_id) {
      await client.query(
        `UPDATE spend_budgets
         SET po_committed_amount = GREATEST(0, po_committed_amount - $1),
             actual_spent_amount = actual_spent_amount + $2,
             updated_at = now()
         WHERE id = $3`,
        [Number(po.subtotal), Number(inv.subtotal), po.budget_id]
      );
    }

    // Automatically post Balanced Immutable Double-Entry Journal (AP Recognition)
    const jrnId = `jrn-${crypto.randomUUID().slice(0, 8)}`;
    const jrnNumber = `JRN-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const lines = [
      { coa: '5100', accountName: 'Beban Operasional Properti', debit: Number(inv.subtotal), credit: 0 },
      ...(Number(inv.ppn_amount) > 0
        ? [{ coa: '1151', accountName: `PPN Masukan (${inv.ppn_rate}%)`, debit: Number(inv.ppn_amount), credit: 0 }]
        : []),
      ...(Number(inv.pph_amount) > 0
        ? [{ coa: '2123', accountName: `Utang ${inv.pph_type}`, debit: 0, credit: Number(inv.pph_amount) }]
        : []),
      { coa: '2101', accountName: 'Utang Usaha Vendor (Net)', debit: 0, credit: Number(inv.net_payable) },
    ];
    const totalDebit = Number(inv.gross_amount);
    const totalCredit = Number(inv.net_payable) + Number(inv.pph_amount);

    await client.query(
      `INSERT INTO spend_journals (
        id, tenant_id, journal_number, source_type, source_id, posting_date, description,
        lines, total_debit, total_credit, status, posted_by
      ) VALUES ($1,$2,$3,'invoice',$4,CURRENT_DATE,$5,$6::jsonb,$7,$8,'posted',$9)`,
      [
        jrnId,
        auth.tenantId,
        jrnNumber,
        inv.id,
        `Pengakuan Utang Usaha & Pajak — ${inv.invoice_number} (${inv.vendor_name})`,
        JSON.stringify(lines),
        totalDebit,
        totalCredit,
        auth.fullName,
      ]
    );

    await writeAudit(
      client,
      auth,
      'invoice.approved',
      'invoice',
      inv.id,
      `Menyetujui AP ${inv.invoice_number} & memposting jurnal seimbang ${jrnNumber}`
    );
    return rows[0];
  });

  if (!updated) return c.json({ error: 'Invoice tidak ditemukan atau sudah diproses.' }, 409);
  return c.json({ ok: true, invoice: updated });
});

// ============================================================================
// Payment Execution & Partial/Full Allocation + Balanced Payment Journal
// ============================================================================
app.post('/api/v1/payments', async (c) => {
  const auth = requireAuth(c, ['finance']);
  if (auth instanceof Response) return auth;

  const body = await c.req
    .json<{ invoiceId?: string; amount?: number; bankReference?: string; paymentMethod?: string }>()
    .catch(() => ({} as { invoiceId?: string; amount?: number; bankReference?: string; paymentMethod?: string }));

  const invoiceId = String(body.invoiceId || '').trim();
  const bankReference = String(body.bankReference || '').trim();
  const payAmount = Math.round(Number(body.amount || 0));

  if (!invoiceId || !bankReference || payAmount <= 0) {
    return c.json({ error: 'Invoice, nominal bayar (>0), dan nomor referensi bank wajib diisi.' }, 400);
  }

  try {
    const payment = await withTenantTx(auth.tenantId, async (client) => {
      const { rows: invRows } = await client.query(`SELECT * FROM spend_invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
      const inv = invRows[0];
      if (!inv) throw new Error('INV_NOT_FOUND');
      if (inv.status !== 'approved' && inv.status !== 'partially_paid') throw new Error('INV_NOT_APPROVED');

      // Maker-Checker guard: vendor bank account must be verified before disbursement!
      const { rows: vRows } = await client.query(`SELECT bank_verified FROM spend_vendors WHERE id = $1`, [inv.vendor_id]);
      if (!vRows[0]?.bank_verified) throw new Error('BANK_UNVERIFIED');

      const outstanding = Number(inv.net_payable) - Number(inv.paid_amount);
      if (payAmount > outstanding) throw new Error('EXCEEDS_OUTSTANDING');

      const payId = `pay-${crypto.randomUUID().slice(0, 8)}`;
      const payNumber = `PAY-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;

      const { rows } = await client.query(
        `INSERT INTO spend_payments (
          id, tenant_id, payment_number, invoice_id, vendor_id, vendor_name,
          amount, payment_method, bank_reference, payment_date, status, created_by_user_id, created_by_name
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_DATE,'confirmed',$10,$11)
        RETURNING *`,
        [
          payId,
          auth.tenantId,
          payNumber,
          inv.id,
          inv.vendor_id,
          inv.vendor_name,
          payAmount,
          String(body.paymentMethod || 'BANK_TRANSFER').slice(0, 32),
          bankReference.slice(0, 80),
          auth.sub,
          auth.fullName,
        ]
      );

      const newPaid = Number(inv.paid_amount) + payAmount;
      const nextStatus = newPaid >= Number(inv.net_payable) ? 'paid' : 'partially_paid';
      await client.query(`UPDATE spend_invoices SET paid_amount = $1, status = $2, updated_at = now() WHERE id = $3`, [
        newPaid,
        nextStatus,
        inv.id,
      ]);

      // Balanced Payment Journal
      const jrnId = `jrn-${crypto.randomUUID().slice(0, 8)}`;
      const jrnNumber = `JRN-2612-${String(Math.floor(1000 + Math.random() * 8999))}`;
      const lines = [
        { coa: '2101', accountName: 'Utang Usaha Vendor', debit: payAmount, credit: 0 },
        { coa: '1112', accountName: 'Kas & Bank Operasional', debit: 0, credit: payAmount },
      ];
      await client.query(
        `INSERT INTO spend_journals (
          id, tenant_id, journal_number, source_type, source_id, posting_date, description,
          lines, total_debit, total_credit, status, posted_by
        ) VALUES ($1,$2,$3,'payment',$4,CURRENT_DATE,$5,$6::jsonb,$7,$7,'posted',$8)`,
        [
          jrnId,
          auth.tenantId,
          jrnNumber,
          payId,
          `Pembayaran ${payNumber} untuk ${inv.invoice_number} (Ref: ${bankReference})`,
          JSON.stringify(lines),
          payAmount,
          auth.fullName,
        ]
      );

      await writeAudit(
        client,
        auth,
        'payment.confirmed',
        'payment',
        payId,
        `Konfirmasi pembayaran ${payNumber} sebesar Rp${payAmount.toLocaleString('id-ID')} (${nextStatus})`
      );
      return rows[0];
    });

    return c.json({ ok: true, payment }, 201);
  } catch (err) {
    const m = err instanceof Error ? err.message : '';
    if (m === 'INV_NOT_FOUND') return c.json({ error: 'Invoice tidak ditemukan.' }, 404);
    if (m === 'INV_NOT_APPROVED') return c.json({ error: 'Invoice harus berstatus Approved sebelum dibayar.' }, 409);
    if (m === 'BANK_UNVERIFIED') {
      return c.json({ error: 'Maker-Checker Guard: Rekening bank vendor belum terverifikasi Finance.' }, 403);
    }
    if (m === 'EXCEEDS_OUTSTANDING') {
      return c.json({ error: 'Nominal pembayaran melebihi sisa tagihan (outstanding) invoice.' }, 400);
    }
    throw err;
  }
});

// ============================================================================
// Private Attachment Upload (Neon Object Storage — PDF/PNG/JPG/WEBP only <=3MB)
// ============================================================================
app.post('/api/v1/attachments', async (c) => {
  const auth = requireAuth(c, ['requester', 'approver', 'purchasing', 'finance', 'vendor']);
  if (auth instanceof Response) return auth;

  const body = await c.req
    .json<{ entityType?: string; entityId?: string; filename?: string; dataUrl?: string }>()
    .catch(() => ({} as { entityType?: string; entityId?: string; filename?: string; dataUrl?: string }));

  const entityType = String(body.entityType || '').trim();
  const entityId = String(body.entityId || '').trim();
  const dataUrl = String(body.dataUrl || '').trim();

  if (!['vendor', 'invoice', 'payment', 'purchase_request'].includes(entityType) || !VALID_ID_RE.test(entityId)) {
    return c.json({ error: 'Parameter entitas lampiran tidak valid.' }, 400);
  }

  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return c.json({ error: 'Format lampiran tidak valid. Unggah PDF, PNG, JPG, atau WEBP.' }, 415);

  const contentType = match[1].toLowerCase();
  const ext = ALLOWED_UPLOAD_MIMES.get(contentType);
  if (!ext) {
    return c.json({ error: `Tipe file "${contentType}" ditolak demi keamanan.` }, 415);
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_UPLOAD_BYTES) {
    return c.json({ error: 'Ukuran file lampiran maksimal 3 MB.' }, 413);
  }

  const fileId = crypto.randomUUID();
  const objectKey = `spend/${auth.tenantId}/${entityType}/${entityId}/${fileId}.${ext}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: objectKey,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'private, max-age=3600',
    })
  );

  await withTenantTx(auth.tenantId, async (client) => {
    await client.query(
      `INSERT INTO spend_attachments (id, tenant_id, entity_type, entity_id, object_key, original_filename, content_type, size_bytes, uploaded_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        fileId,
        auth.tenantId,
        entityType,
        entityId,
        objectKey,
        String(body.filename || `dokumen.${ext}`).slice(0, 120),
        contentType,
        buffer.byteLength,
        auth.sub,
      ]
    );
  });

  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: BUCKET_NAME, Key: objectKey }),
    { expiresIn: 900 }
  );

  return c.json({ ok: true, id: fileId, key: objectKey, sizeBytes: buffer.byteLength, url }, 201);
});

// ============================================================================
// Neon Realtime Sealed Live Audit Feed
// ============================================================================
app.post('/api/v1/realtime/feed', async (c) => {
  const auth = requireAuth(c);
  if (auth instanceof Response) return auth;

  const query = rawSql<{
    id: string;
    actor_role: string;
    action: string;
    summary: string;
    occurred_at: string;
  }>(
    `SELECT id, actor_role, action, summary, occurred_at
     FROM spend_realtime_feed
     WHERE tenant_id = $1
     ORDER BY occurred_at DESC
     LIMIT 25`,
    [auth.tenantId]
  );
  const sealed = await getRealtime().seal({ query });
  return c.json(sealed);
});

export default app;
