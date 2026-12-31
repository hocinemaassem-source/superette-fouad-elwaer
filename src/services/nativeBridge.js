import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Syncs Android status bar colors and icon contrast with Dark/Light theme.
 */
export async function syncNativeStatusBar(isDark) {
  if (!isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: isDark ? '#020617' : '#ffffff' });
  } catch {
    // Ignore on platforms where status bar customization is unavailable
  }
}

/**
 * Hides native Capacitor splash screen once React has mounted.
 */
export async function hideNativeSplash() {
  if (!isNativePlatform()) return;
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore safely
  }
}

/**
 * Registers Android hardware back button handler:
 * - Calls `canNavigateBack()` / `onNavigateBack()` to step back within app routes.
 * - On the home screen, requires double-tap within 2 seconds to exit.
 */
export function registerAndroidBackButton({ canNavigateBack, onNavigateBack, onExitPrompt }) {
  if (!isNativePlatform()) {
    return () => {};
  }

  let lastBackPress = 0;
  let listenerHandle = null;

  CapApp.addListener('backButton', () => {
    if (canNavigateBack()) {
      onNavigateBack();
      return;
    }

    const now = Date.now();
    if (now - lastBackPress < 2000) {
      CapApp.exitApp();
    } else {
      lastBackPress = now;
      if (typeof onExitPrompt === 'function') {
        onExitPrompt();
      }
    }
  }).then((handle) => {
    listenerHandle = handle;
  }).catch(() => {
    // Ignore safely
  });

  return () => {
    if (listenerHandle && typeof listenerHandle.remove === 'function') {
      listenerHandle.remove();
    }
  };
}
