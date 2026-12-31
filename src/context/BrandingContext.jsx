import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  APP_CONFIG,
  COLLECTIONS,
  SETTINGS_DOCS,
  STORAGE_KEYS,
} from '../config/appConfig';
import { db, isFirebaseConfigured } from '../firebase/config';
import { getStoredValue, setStoredValue } from '../services/preferencesStorage';

const DEFAULT_BRANDING = {
  storeName: APP_CONFIG.APP_NAME,
  logoBase64: '',
};

const BrandingContext = createContext({
  storeName: APP_CONFIG.APP_NAME,
  logoBase64: '',
  loadingBranding: false,
  saveBranding: async () => {},
});

function isSafeImageDataUrl(value) {
  return (
    typeof value === 'string' &&
    value.startsWith('data:image/') &&
    value.length <= APP_CONFIG.MAX_LOGO_BASE64_LENGTH
  );
}

export function BrandingProvider({ children }) {
  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const [loadingBranding, setLoadingBranding] = useState(true);

  useEffect(() => {
    let mounted = true;
    getStoredValue(STORAGE_KEYS.BRANDING).then((raw) => {
      if (!mounted) return;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          setBranding({
            storeName: parsed.storeName?.trim() || APP_CONFIG.APP_NAME,
            logoBase64: isSafeImageDataUrl(parsed.logoBase64) ? parsed.logoBase64 : '',
          });
        } catch {
          // Ignore malformed cache
        }
      }
      setLoadingBranding(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return undefined;
    }

    const brandingRef = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BRANDING);
    const unsubscribe = onSnapshot(
      brandingRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const next = {
            storeName:
              typeof data.storeName === 'string' && data.storeName.trim()
                ? data.storeName.trim()
                : APP_CONFIG.APP_NAME,
            logoBase64: isSafeImageDataUrl(data.logoBase64) ? data.logoBase64 : '',
          };
          setBranding(next);
          setStoredValue(STORAGE_KEYS.BRANDING, JSON.stringify(next));
        }
        setLoadingBranding(false);
      },
      () => {
        // Keep cached or default branding cleanly if offline or unauthorized
        setLoadingBranding(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const saveBranding = useCallback(async ({ storeName, logoBase64 }) => {
    if (!isFirebaseConfigured || !db) {
      throw new Error('لم يتم تهيئة اتصال Firebase بعد.');
    }

    const cleanName = (storeName || '').trim() || APP_CONFIG.APP_NAME;
    const cleanLogo = logoBase64 || '';

    if (cleanLogo && !isSafeImageDataUrl(cleanLogo)) {
      throw new Error('حجم الشعار يتجاوز الحد المسموح (100 كيلوبايت) أو الصيغة غير صالحة.');
    }

    const brandingRef = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BRANDING);
    await setDoc(
      brandingRef,
      {
        storeName: cleanName,
        logoBase64: cleanLogo,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    const next = { storeName: cleanName, logoBase64: cleanLogo };
    setBranding(next);
    await setStoredValue(STORAGE_KEYS.BRANDING, JSON.stringify(next));
  }, []);

  return (
    <BrandingContext.Provider
      value={{
        storeName: branding.storeName,
        logoBase64: branding.logoBase64,
        loadingBranding,
        saveBranding,
      }}
    >
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
