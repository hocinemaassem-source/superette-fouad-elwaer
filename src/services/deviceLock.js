import { Device } from '@capacitor/device';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import { COLLECTIONS, STORAGE_KEYS } from '../config/appConfig';
import {
  getStoredValue,
  removeStoredValue,
  setStoredValue,
} from './preferencesStorage';

const CODE_REGEX = /^[A-Z0-9_-]{4,64}$/;

export const ACTIVATION_ERRORS = {
  INVALID_OR_INACTIVE: 'كود التفعيل غير صالح أو موقوف.',
  REVOKED: 'تم إلغاء تفعيل هذا الجهاز عن بُعد من طرف المطور.',
  UNCONFIGURED: 'اتصال Firebase غير مهيأ. يرجى إعداد متغيرات البيئة أولاً.',
};

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

function generateFallbackUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`;
  }
  const rand = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `web-${rand()}${rand()}-${rand()}-${rand()}-${rand()}-${rand()}${rand()}${rand()}`;
}

/**
 * Normalizes an activation code by trimming whitespace and uppercasing.
 */
export function normalizeActivationCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

/**
 * Retrieves the persistent unique device identifier:
 * - On native Android: Device.getId() via @capacitor/device.
 * - On web browser: persistent UUID stored in @capacitor/preferences / localStorage.
 */
export async function getPersistentDeviceId() {
  if (isNativePlatform()) {
    try {
      const info = await Device.getId();
      if (info?.identifier && String(info.identifier).trim().length >= 6) {
        const nativeId = String(info.identifier).trim();
        await setStoredValue(STORAGE_KEYS.DEVICE_ID, nativeId);
        return nativeId;
      }
    } catch {
      // Fall through to persistent local fallback
    }
  }

  const existing = await getStoredValue(STORAGE_KEYS.DEVICE_ID);
  if (existing && existing.trim().length >= 6) {
    return existing.trim();
  }

  const generated = generateFallbackUuid();
  await setStoredValue(STORAGE_KEYS.DEVICE_ID, generated);
  return generated;
}

export async function getSavedActivationCode() {
  const saved = await getStoredValue(STORAGE_KEYS.ACTIVATION_CODE);
  return saved ? normalizeActivationCode(saved) : '';
}

export async function saveActivationCode(code) {
  const clean = normalizeActivationCode(code);
  if (clean) {
    await setStoredValue(STORAGE_KEYS.ACTIVATION_CODE, clean);
  }
}

export async function clearSavedActivationCode() {
  await removeStoredValue(STORAGE_KEYS.ACTIVATION_CODE);
}

/**
 * Verifies an activation code against `activation_codes/{CODE}`.
 * Any code with `active === true` is reusable across authorized phones without device lockout.
 */
export async function activateDeviceWithCode(rawCode, { deviceIdOverride = null } = {}) {
  const code = normalizeActivationCode(rawCode);
  if (!CODE_REGEX.test(code)) {
    throw new Error(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);
  }

  if (!isFirebaseConfigured || !db) {
    throw new Error(ACTIVATION_ERRORS.UNCONFIGURED);
  }

  const currentDeviceId = deviceIdOverride || (await getPersistentDeviceId());
  const codeRef = doc(db, COLLECTIONS.ACTIVATION_CODES, code);
  const snap = await getDoc(codeRef);

  if (!snap.exists()) {
    throw new Error(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);
  }

  const data = snap.data() || {};
  if (data.active !== true) {
    throw new Error(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);
  }

  await saveActivationCode(code);
  return {
    code,
    deviceId: currentDeviceId,
    label: data.label || '',
    reusable: true,
  };
}

/**
 * Maintains a real-time onSnapshot listener on `activation_codes/{code}`.
 * Immediately invokes `onRevoked` if developer sets `active: false` or deletes the code.
 */
export function subscribeToActivationStatus({ code, deviceId, onValid, onRevoked }) {
  if (!isFirebaseConfigured || !db || !code) {
    return () => {};
  }

  const codeRef = doc(db, COLLECTIONS.ACTIVATION_CODES, normalizeActivationCode(code));
  return onSnapshot(
    codeRef,
    (snap) => {
      if (!snap.exists()) {
        onRevoked(ACTIVATION_ERRORS.REVOKED);
        return;
      }

      const data = snap.data() || {};
      if (data.active !== true) {
        onRevoked(ACTIVATION_ERRORS.REVOKED);
        return;
      }

      onValid({
        code: normalizeActivationCode(code),
        label: data.label || '',
        deviceId: deviceId || '',
      });
    },
    (err) => {
      // Only revoke on explicit permission-denied; tolerate temporary offline states cleanly
      if (err?.code === 'permission-denied') {
        onRevoked(ACTIVATION_ERRORS.REVOKED);
      }
    }
  );
}
