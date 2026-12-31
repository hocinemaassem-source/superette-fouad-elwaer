import { Preferences } from '@capacitor/preferences';

/**
 * Unified local persistence helper backed by @capacitor/preferences
 * (SharedPreferences on Android, localStorage on Web).
 */
export async function getStoredValue(key) {
  try {
    const { value } = await Preferences.get({ key });
    return value ?? null;
  } catch {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}

export async function setStoredValue(key, value) {
  try {
    await Preferences.set({ key, value: String(value) });
  } catch {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage quota / privacy errors safely
    }
  }
}

export async function removeStoredValue(key) {
  try {
    await Preferences.remove({ key });
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors safely
    }
  }
}
