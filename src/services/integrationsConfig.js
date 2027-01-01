import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Preferences } from '@capacitor/preferences';
import { db, isFirebaseConfigured } from '../firebase/config';
import { COLLECTIONS, SETTINGS_DOCS, STORAGE_KEYS } from '../config/appConfig';

export const DEFAULT_INTEGRATIONS_CONFIG = {
  telegramBotToken: '',
  telegramChatId: '',
  oneSignalAppId: '',
  oneSignalRestKey: '',
  googleSheetsWebhookUrl: '',
  telegramEnabled: true,
  oneSignalEnabled: true,
  sheetsBackupEnabled: true,
};

let memoryCache = null;

/**
 * Normalizes integration settings from Firestore (`settings/integrations` or legacy docs)
 * supporting both camelCase canonical keys and short aliases.
 */
export function normalizeIntegrationsConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    telegramBotToken: String(src.telegramBotToken ?? src.botToken ?? '').trim(),
    telegramChatId: String(src.telegramChatId ?? src.chatId ?? '').trim(),
    oneSignalAppId: String(src.oneSignalAppId ?? src.appId ?? '').trim(),
    oneSignalRestKey: String(src.oneSignalRestKey ?? src.restApiKey ?? '').trim(),
    googleSheetsWebhookUrl: String(
      src.googleSheetsWebhookUrl ?? src.driveWebhookUrl ?? src.appsScriptWebhook ?? ''
    ).trim(),
    telegramEnabled: src.telegramEnabled !== false,
    oneSignalEnabled: src.oneSignalEnabled !== false,
    sheetsBackupEnabled: src.sheetsBackupEnabled !== false,
  };
}

/**
 * Reads cached integration settings from `@capacitor/preferences` (native Android)
 * or `localStorage` (web fallback) so keys survive offline starts and in-place APK updates.
 */
export async function readCachedIntegrations() {
  if (memoryCache) return memoryCache;

  try {
    const { value } = await Preferences.get({ key: STORAGE_KEYS.INTEGRATIONS });
    if (value) {
      memoryCache = normalizeIntegrationsConfig(JSON.parse(value));
      return memoryCache;
    }
  } catch {
    // Fall back to localStorage
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEYS.INTEGRATIONS);
      if (raw) {
        memoryCache = normalizeIntegrationsConfig(JSON.parse(raw));
        return memoryCache;
      }
    }
  } catch {
    // Ignore storage errors
  }

  return { ...DEFAULT_INTEGRATIONS_CONFIG };
}

/**
 * Persists integration settings into `@capacitor/preferences` and `localStorage`.
 */
export async function writeCachedIntegrations(config) {
  const normalized = normalizeIntegrationsConfig(config);
  memoryCache = normalized;
  const serialized = JSON.stringify(normalized);

  try {
    await Preferences.set({ key: STORAGE_KEYS.INTEGRATIONS, value: serialized });
  } catch {
    // Ignore on web environments without native bridge
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.INTEGRATIONS, serialized);
    }
  } catch {
    // Ignore storage quota errors
  }

  return normalized;
}

/**
 * Clears in-memory cache (used primarily in unit tests).
 */
export function resetIntegrationsMemoryCache() {
  memoryCache = null;
}

/**
 * Hydrates integration settings from Firestore `settings/integrations`
 * (with seamless fallback to legacy `settings/notifications` & `settings/backup`),
 * caches them locally, and returns the effective config.
 */
export async function hydrateIntegrationsConfig() {
  const cached = await readCachedIntegrations();
  if (!isFirebaseConfigured || !db) return cached;

  try {
    const intSnap = await getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.INTEGRATIONS));
    if (intSnap.exists()) {
      return await writeCachedIntegrations(intSnap.data());
    }

    // Backwards-compatible fallback to legacy split docs
    const [notifSnap, backupSnap] = await Promise.all([
      getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.NOTIFICATIONS)).catch(() => null),
      getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BACKUP)).catch(() => null),
    ]);

    const merged = {
      ...(notifSnap?.exists?.() ? notifSnap.data() : {}),
      ...(backupSnap?.exists?.() ? backupSnap.data() : {}),
    };

    if (Object.keys(merged).length > 0) {
      return await writeCachedIntegrations(merged);
    }
  } catch {
    // Offline or permission fallback: return local cached keys
  }

  return cached;
}

/**
 * Subscribes to live Firestore `settings/integrations` updates so every authenticated
 * device automatically hydrates saved keys on startup and after APK updates.
 */
export function subscribeIntegrationsConfig(onUpdate) {
  let active = true;

  // Immediate cache hydration for zero-latency startup
  void readCachedIntegrations().then((cached) => {
    if (active && typeof onUpdate === 'function') {
      onUpdate(cached);
    }
  });

  if (!isFirebaseConfigured || !db) {
    return () => {
      active = false;
    };
  }

  const ref = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.INTEGRATIONS);
  const unsubscribe = onSnapshot(
    ref,
    (snap) => {
      if (!active) return;
      if (snap.exists()) {
        void writeCachedIntegrations(snap.data()).then((normalized) => {
          if (active && typeof onUpdate === 'function') {
            onUpdate(normalized);
          }
        });
      } else {
        // Hydrate legacy docs if settings/integrations hasn't been written yet
        void hydrateIntegrationsConfig().then((hydrated) => {
          if (active && typeof onUpdate === 'function') {
            onUpdate(hydrated);
          }
        });
      }
    },
    () => {
      // Keep cached keys when offline
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

/**
 * Owner-only write: saves centralized integration settings into Firestore `settings/integrations`
 * and updates the local `@capacitor/preferences` cache immediately.
 */
export async function saveIntegrationsConfig(partialConfig) {
  if (!isFirebaseConfigured || !db) {
    throw new Error('اتصال Firebase غير مهيأ بعد.');
  }

  const current = await readCachedIntegrations();
  const merged = normalizeIntegrationsConfig({ ...current, ...partialConfig });

  if (merged.googleSheetsWebhookUrl && !merged.googleSheetsWebhookUrl.startsWith('https://')) {
    throw new Error('يجب أن يبدأ رابط Google Sheets بـ https://');
  }

  const payload = {
    telegramBotToken: merged.telegramBotToken,
    telegramChatId: merged.telegramChatId,
    googleSheetsWebhookUrl: merged.googleSheetsWebhookUrl,
    telegramEnabled: merged.telegramEnabled,
    sheetsBackupEnabled: merged.sheetsBackupEnabled,
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.INTEGRATIONS), payload, {
    merge: true,
  });

  return await writeCachedIntegrations(merged);
}
