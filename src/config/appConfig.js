/**
 * Centralized white-label configuration and domain constants.
 */
export const APP_CONFIG = {
  APP_NAME: 'سوبيرات فؤاد الواعر',
  APP_SUBTITLE: 'نظام إدارة السوبيرات والمتابعة عن بُعد',
  CURRENCY: 'دج',
  LOCALE: 'ar-DZ',
  MAX_LOGO_BYTES: 100 * 1024, // 100 KB max raw image payload
  MAX_LOGO_BASE64_LENGTH: 140000, // Base64 string ceiling matching firestore.rules
  LOGO_MAX_DIMENSION: 256,
  DEFAULT_CREDIT_LIMIT: 5000,
  RECEIPT_MAX_WIDTH: 800,
  RECEIPT_JPEG_QUALITY: 0.6,
  RECEIPT_MAX_BYTES: 120 * 1024, // Target <120KB for Spark-plan Firestore
  RECEIPT_MAX_BASE64_LENGTH: 165000,
};

export const ONESIGNAL_APP_ID = 'cea91871-c9c5-484c-b19d-21fa5c9930cb';
export const ONESIGNAL_REST_API_KEY = String(
  import.meta.env?.VITE_ONESIGNAL_REST_API_KEY || ''
).trim();

export const CREDIT_TX_TYPES = {
  DEBT: 'DEBT',
  PAYMENT: 'PAYMENT',
};

export const ROLES = {
  OWNER: 'owner',
  STAFF: 'staff',
};

export const ROLE_LABELS = {
  [ROLES.OWNER]: 'المالك',
  [ROLES.STAFF]: 'الموظف',
};

export const COLLECTIONS = {
  USERS: 'users',
  SETTINGS: 'settings',
  ACTIVATION_CODES: 'activation_codes',
  CUSTOMERS: 'customers',
  CREDIT_TRANSACTIONS: 'credit_transactions',
  SUPPLIER_INVOICES: 'supplier_invoices',
  RECEIPT_IMAGES: 'receipt_images',
  EXPENSES: 'expenses',
  LOW_STOCK: 'low_stock',
  SHIFT_CLOSINGS: 'shift_closings',
  CORRECTION_REQUESTS: 'correction_requests',
};

export const SETTINGS_DOCS = {
  BRANDING: 'branding',
  BOOTSTRAP: 'bootstrap',
  CREDITS: 'credits',
  NOTIFICATIONS: 'notifications',
  BACKUP: 'backup',
  INTEGRATIONS: 'integrations',
};

export const STORAGE_KEYS = {
  THEME: 'superette_theme_mode',
  BRANDING: 'superette_branding_cache_v1',
  INTEGRATIONS: 'superette_integrations_cache_v1',
  DEVICE_ID: 'superette_device_uuid_v1',
  ACTIVATION_CODE: 'superette_activation_code_v1',
  SESSION_ID: 'superette_session_id_v1',
};

/**
 * Formats a numeric amount cleanly for Algerian Dinar display (used inside dir="ltr").
 */
export function formatAmount(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '0';
  }
  return new Intl.NumberFormat('fr-DZ', {
    maximumFractionDigits: 2,
  }).format(numeric);
}
