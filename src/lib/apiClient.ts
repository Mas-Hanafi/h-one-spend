import {
  createRealtimeClient,
  nodePostgresParsers,
  type SealedLiveQuery,
} from '@neon/realtime/client';
import type { PphType } from './spendDomain';
import type { BootstrapSnapshot, SpendAuthUser } from '../types/spend';

export const NEON_API_URL = (import.meta.env.VITE_NEON_API_URL || '').replace(/\/$/, '');
export const NEON_REALTIME_URL = import.meta.env.VITE_NEON_REALTIME_URL || '';
export const isRealtimeConfigured = Boolean(NEON_API_URL && NEON_REALTIME_URL);

const SESSION_KEY = 'hone_spend_session_v1';

export interface StoredSession {
  token: string;
  user: SpendAuthUser;
}

export function loadStoredSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed?.token || !parsed?.user?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: StoredSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export const spendRealtimeClient = isRealtimeConfigured
  ? createRealtimeClient({
      url: NEON_REALTIME_URL,
      parsers: { ...nodePostgresParsers },
    })
  : null;

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = loadStoredSession();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }

  const res = await fetch(`${NEON_API_URL}${path}`, { ...init, headers });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Permintaan gagal (HTTP ${res.status})`);
  }
  return json;
}

export async function loginSpend(email: string, pin: string): Promise<StoredSession> {
  const res = await apiRequest<{ ok: boolean; token: string; user: SpendAuthUser }>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, pin }),
  });
  const session = { token: res.token, user: res.user };
  saveStoredSession(session);
  return session;
}

export async function fetchMe(): Promise<SpendAuthUser | null> {
  const existing = loadStoredSession();
  if (!existing) return null;
  try {
    const res = await apiRequest<{ ok: boolean; user: SpendAuthUser }>('/api/v1/auth/me');
    return res.user;
  } catch {
    clearStoredSession();
    return null;
  }
}

export async function fetchBootstrap(): Promise<BootstrapSnapshot> {
  const res = await apiRequest<{ ok: boolean; data: BootstrapSnapshot }>('/api/v1/bootstrap');
  return res.data;
}

export async function createPurchaseRequest(payload: {
  propertyId: string;
  departmentId: string;
  budgetId?: string;
  title: string;
  category: string;
  neededDate: string;
  isEmergency?: boolean;
  justification: string;
  items: Array<{ name: string; qty: number; uom: string; unitPrice: number }>;
}) {
  return apiRequest('/api/v1/purchase-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function decidePurchaseRequest(
  prId: string,
  decision: 'approved' | 'returned' | 'rejected',
  note: string
) {
  return apiRequest(`/api/v1/purchase-requests/${prId}/decide`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });
}

export async function createRfq(payload: {
  prId: string;
  title: string;
  invitedVendorIds: string[];
  deadlineDays?: number;
}) {
  return apiRequest('/api/v1/rfqs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitVendorQuotation(
  rfqId: string,
  payload: {
    subtotal: number;
    shippingFee: number;
    leadTimeDays: number;
    paymentTerms: string;
    notes: string;
  }
) {
  return apiRequest(`/api/v1/rfqs/${rfqId}/quotations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function awardRfq(
  rfqId: string,
  payload: { quotationId: string; awardReason: string; poType: 'goods' | 'service' }
) {
  return apiRequest(`/api/v1/rfqs/${rfqId}/award`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function acknowledgePo(poId: string) {
  return apiRequest(`/api/v1/purchase-orders/${poId}/acknowledge`, { method: 'POST' });
}

export async function recordGoodsReceipt(
  poId: string,
  payload: { deliveryNoteNo: string; receivedValue: number; discrepancyNote?: string }
) {
  return apiRequest(`/api/v1/purchase-orders/${poId}/receive`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitInvoice(payload: {
  poId: string;
  invoiceNumber: string;
  fakturPajakNo: string;
  subtotal: number;
  ppnRate: number;
  pphType: PphType;
  dueDays: number;
  attachmentKey?: string;
}) {
  return apiRequest('/api/v1/invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function approveInvoice(invoiceId: string) {
  return apiRequest(`/api/v1/invoices/${invoiceId}/approve`, { method: 'POST' });
}

export async function recordPayment(payload: {
  invoiceId: string;
  amount: number;
  bankReference: string;
  paymentMethod?: string;
}) {
  return apiRequest('/api/v1/payments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function registerVendor(payload: {
  name: string;
  category: string;
  npwp: string;
  email: string;
  phone: string;
  city: string;
  bankName: string;
  bankHolder: string;
  bankAccountNumber: string;
}) {
  return apiRequest('/api/v1/vendors', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyVendor(
  vendorId: string,
  status: 'approved' | 'rejected' | 'suspended',
  verifyBank: boolean
) {
  return apiRequest(`/api/v1/vendors/${vendorId}/verify`, {
    method: 'POST',
    body: JSON.stringify({ status, verifyBank }),
  });
}

export async function uploadAttachment(payload: {
  entityType: 'vendor' | 'invoice' | 'payment' | 'purchase_request';
  entityId: string;
  filename: string;
  dataUrl: string;
}) {
  return apiRequest<{ ok: boolean; id: string; key: string; url: string }>('/api/v1/attachments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface RealtimeAuditRow {
  id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  summary: string;
  occurred_at: string;
}

export async function fetchSealedAuditFeed(): Promise<SealedLiveQuery<RealtimeAuditRow>> {
  return apiRequest<SealedLiveQuery<RealtimeAuditRow>>('/api/v1/realtime/feed', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
