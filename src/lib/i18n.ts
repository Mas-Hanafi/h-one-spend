export type SpendLocale = 'en-US' | 'id-ID';

export const SPEND_LOCALE_KEY = 'hone-spend-locale';

export const SPEND_DICT = {
  'en-US': {
    // Login
    'login.badge': 'Hospitality Procurement & Finance OS',
    'login.heroTitle': 'Unified Procure-to-Pay, Vendor Portal & AP Control',
    'login.heroDesc':
      'One platform for Purchase Requests, SoD Approval, RFQ & Bid Comparison, PO, Goods Receipt, 3-Way Matching (PPN 11% & PPh 23/4(2)), Budget Commitment, Payments, and Immutable Double-Entry Journals.',
    'login.heading': 'Sign in to HOne Spend',
    'login.subheading': 'Choose Internal Workspace (Hotel/Resort) or External Vendor Portal, then enter your PIN.',
    'login.tabInternal': 'Internal Workspace (5 Roles)',
    'login.tabVendor': 'Vendor Portal (2 Suppliers)',
    'login.emailLabel': 'Account Email',
    'login.pinLabel': 'Access PIN (4–8 Digits)',
    'login.pinPlaceholder': 'Enter PIN...',
    'login.submit': 'Sign in to HOne Spend',
    'login.submitting': 'Verifying Postgres Session...',
    'login.invalidInput': 'Enter a valid email and 4–8 digit numeric PIN.',
    // Navigation
    'nav.vendorPortal': 'Vendor Portal',
    'nav.overview': 'Overview & Budget',
    'nav.procurement': 'Procurement (PR/RFQ/PO)',
    'nav.finance': 'AP, 3-Way Match & Tax',
    'nav.vendors': 'Vendor Ecosystem',
    'nav.audit': 'Audit Trail & GL Journals',
    // Overview
    'overview.title': 'Executive Spend & Budget Control',
    'overview.openProcurement': 'Open Procurement',
    'overview.totalBudget': 'Total Effective Budget',
    'overview.available': 'Available',
    'overview.openCommitments': 'Open Commitments (PR + PO)',
    'overview.apOutstanding': 'AP Outstanding (Net Payable)',
    // Finance AP & Aging
    'finance.title': 'Accounts Payable, 3-Way Match & Indonesian Tax',
    'finance.subtitle':
      'Verify 3-Way Match (PO + GR/BAST + Invoice), PPN 11% input tax, PPh 23 / 4(2) withholding, payment allocation & immutable journals.',
    'finance.exportCsv': 'Export AP & Tax CSV',
    'finance.agingTitle': 'AP Aging & Payment Forecast',
    'finance.agingCurrent': 'Current (Not Due)',
    'finance.aging1_30': '1–30 Days Overdue',
    'finance.aging31_60': '31–60 Days Overdue',
    'finance.aging60Plus': '60+ Days Overdue',
    // Vendors & Performance
    'vendors.title': 'Vendor Ecosystem & Maker-Checker Bank Vault',
    'vendors.subtitle': 'AES-256-GCM encrypted bank accounts, Finance maker-checker verification & private document storage.',
    'vendors.perfTitle': 'Vendor Performance Scorecard',
    'vendors.perfOrders': 'POs',
    'vendors.perfFulfillment': 'Fulfillment',
    'vendors.perfMatch': 'Clean 3-Way Match',
    'vendors.perfBilled': 'Total Billed',
    // Audit
    'audit.title': 'Audit Trail, Traceability & Immutable GL Journals',
    'audit.subtitle':
      'End-to-end PR → RFQ → PO → GR → Invoice → Payment → Balanced Double-Entry Journal traceability (Read-Only Auditor compliant).',
    'audit.exportCsv': 'Export Audit Trail CSV',
  },
  'id-ID': {
    // Login
    'login.badge': 'Hospitality Procurement & Finance OS',
    'login.heroTitle': 'Procure-to-Pay, Vendor Portal & Kontrol AP Terpadu',
    'login.heroDesc':
      'Satu platform untuk PR, Approval (SoD), RFQ & Bid Comparison, PO, Goods Receipt, 3-Way Matching (PPN 11% & PPh 23/4(2)), Budget Commitment, Pembayaran, dan Jurnal Double-Entry immutable.',
    'login.heading': 'Masuk ke HOne Spend',
    'login.subheading': 'Pilih Workspace Internal (Hotel/Resort) atau Portal Vendor Eksternal lalu masukkan PIN.',
    'login.tabInternal': 'Internal Workspace (5 Role)',
    'login.tabVendor': 'Vendor Portal (2 Supplier)',
    'login.emailLabel': 'Email Akun',
    'login.pinLabel': 'PIN Akses (4–8 Digit)',
    'login.pinPlaceholder': 'Masukkan PIN...',
    'login.submit': 'Masuk ke HOne Spend',
    'login.submitting': 'Memverifikasi Sesi Postgres...',
    'login.invalidInput': 'Masukkan email dan PIN 4–8 digit angka.',
    // Navigation
    'nav.vendorPortal': 'Portal Vendor',
    'nav.overview': 'Overview & Budget',
    'nav.procurement': 'Procurement (PR/RFQ/PO)',
    'nav.finance': 'AP, 3-Way Match & Tax',
    'nav.vendors': 'Vendor Ecosystem',
    'nav.audit': 'Audit Trail & Jurnal GL',
    // Overview
    'overview.title': 'Executive Spend & Budget Control',
    'overview.openProcurement': 'Buka Procurement',
    'overview.totalBudget': 'Total Anggaran Efektif',
    'overview.available': 'Sisa tersedia',
    'overview.openCommitments': 'Open Commitments (PR + PO)',
    'overview.apOutstanding': 'AP Outstanding (Net Payable)',
    // Finance AP & Aging
    'finance.title': 'Accounts Payable, 3-Way Match & Pajak Indonesia',
    'finance.subtitle':
      'Verifikasi 3-Way Match (PO + GR/BAST + Invoice), PPN Masukan 11%, potongan PPh 23 / 4(2), alokasi bayar & jurnal otomatis.',
    'finance.exportCsv': 'Ekspor CSV AP & Pajak',
    'finance.agingTitle': 'AP Aging & Proyeksi Pembayaran',
    'finance.agingCurrent': 'Lancar (Belum Jatuh Tempo)',
    'finance.aging1_30': 'Telat 1–30 Hari',
    'finance.aging31_60': 'Telat 31–60 Hari',
    'finance.aging60Plus': 'Telat >60 Hari',
    // Vendors & Performance
    'vendors.title': 'Vendor Ecosystem & Brankas Bank Maker-Checker',
    'vendors.subtitle': 'Rekening bank terenkripsi AES-256-GCM, verifikasi maker-checker Finance & penyimpanan dokumen privat.',
    'vendors.perfTitle': 'Scorecard Performa Vendor',
    'vendors.perfOrders': 'PO',
    'vendors.perfFulfillment': 'Pemenuhan',
    'vendors.perfMatch': '3-Way Match Bersih',
    'vendors.perfBilled': 'Total Tagihan',
    // Audit
    'audit.title': 'Audit Trail, Traceability & Immutable GL Journals',
    'audit.subtitle':
      'Penelusuran end-to-end PR → RFQ → PO → GR → Invoice → Payment → Jurnal Double-Entry seimbang (Read-Only Auditor compliant).',
    'audit.exportCsv': 'Ekspor CSV Audit Trail',
  },
} as const;

export type SpendDictKey = keyof (typeof SPEND_DICT)['en-US'];

export function readSpendLocale(): SpendLocale {
  if (typeof window === 'undefined') return 'en-US';
  try {
    return window.localStorage.getItem(SPEND_LOCALE_KEY) === 'id-ID' ? 'id-ID' : 'en-US';
  } catch {
    return 'en-US';
  }
}

export function saveSpendLocale(locale: SpendLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPEND_LOCALE_KEY, locale);
    document.documentElement.lang = locale === 'id-ID' ? 'id' : 'en';
  } catch {
    // ignore storage errors
  }
}

export function tSpend(locale: SpendLocale, key: SpendDictKey): string {
  return SPEND_DICT[locale][key] ?? SPEND_DICT['en-US'][key];
}
