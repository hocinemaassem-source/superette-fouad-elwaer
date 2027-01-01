import { Capacitor } from '@capacitor/core';
import { ONESIGNAL_APP_ID } from '../config/appConfig';

let initializedAppId = '';
let permissionRequested = false;
let lastTaggedRole = '';
let lastExternalId = '';
let waitingForDeviceReady = false;
let pendingRole = null;
let pendingExternalId = null;

function isNativePlatform(isNativeOverride = null) {
  return isNativeOverride !== null ? Boolean(isNativeOverride) : Capacitor.isNativePlatform();
}

function resolveOneSignalPlugin(pluginOverride = null) {
  if (pluginOverride) return pluginOverride;
  if (typeof window === 'undefined') return null;
  // Cordova clobbers window.OneSignal with the ESM/CJS module namespace ({ default }),
  // while window.plugins.OneSignal holds the actual OneSignalPlugin instance directly.
  const candidate =
    window.plugins?.OneSignal || window.OneSignal?.default || window.OneSignal || null;
  return candidate && typeof candidate.initialize === 'function' ? candidate : null;
}

function scheduleInitOnDeviceReady({ appId, role, externalId }) {
  if (role) pendingRole = role;
  if (externalId) pendingExternalId = externalId;
  if (waitingForDeviceReady || typeof document === 'undefined') return;

  waitingForDeviceReady = true;
  document.addEventListener(
    'deviceready',
    () => {
      waitingForDeviceReady = false;
      const nextRole = pendingRole;
      const nextExternalId = pendingExternalId;
      pendingRole = null;
      pendingExternalId = null;
      void initOneSignalNative({
        appId,
        role: nextRole,
        externalId: nextExternalId,
      });
    },
    { once: true }
  );
}

/**
 * Resets module state (used in unit tests).
 */
export function resetOneSignalNativeState() {
  initializedAppId = '';
  permissionRequested = false;
  lastTaggedRole = '';
  lastExternalId = '';
  waitingForDeviceReady = false;
  pendingRole = null;
  pendingExternalId = null;
}

/**
 * Automatically initializes the OneSignal Cordova native SDK on Android,
 * requests Android 13+ notification permission, opts the subscription in,
 * logs the Firebase Auth user UID in, and tags the device role (`owner` | `staff`).
 * Safely no-ops on web or when the native bridge is not yet ready.
 */
export async function initOneSignalNative({
  appId = ONESIGNAL_APP_ID,
  role = null,
  externalId = null,
  pluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return { supported: false, initialized: false };
  }

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!cleanAppId || !plugin) {
    if (!pluginOverride) {
      scheduleInitOnDeviceReady({ appId: cleanAppId, role, externalId });
    }
    return { supported: false, initialized: false };
  }

  try {
    if (initializedAppId !== cleanAppId) {
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }

    let permissionGranted = null;
    if (!permissionRequested && typeof plugin.Notifications?.requestPermission === 'function') {
      permissionRequested = true;
      try {
        permissionGranted = Boolean(await plugin.Notifications.requestPermission(true));
      } catch {
        // Allow retry if the prompt failed transiently; do not block optIn/login/addTag
        permissionRequested = false;
      }
    }

    if (typeof plugin.User?.pushSubscription?.optIn === 'function') {
      plugin.User.pushSubscription.optIn();
    }

    const cleanExternalId = externalId ? String(externalId).trim() : '';
    if (
      cleanExternalId &&
      cleanExternalId !== lastExternalId &&
      typeof plugin.login === 'function'
    ) {
      plugin.login(cleanExternalId);
      lastExternalId = cleanExternalId;
    }

    const cleanRole = role === 'owner' || role === 'staff' ? role : '';
    if (cleanRole && cleanRole !== lastTaggedRole && typeof plugin.User?.addTag === 'function') {
      plugin.User.addTag('role', cleanRole);
      lastTaggedRole = cleanRole;
    }

    return {
      supported: true,
      initialized: true,
      permissionGranted,
      role: cleanRole || lastTaggedRole || null,
    };
  } catch {
    return { supported: true, initialized: false };
  }
}

/**
 * Convenience helper to ensure initialization and associate the user's UID and `role` tag on login.
 */
export async function tagOneSignalUserRole(role, externalId = null) {
  return initOneSignalNative({ role, externalId });
}

/**
 * Logs the current user out of OneSignal when signing out of Firebase Auth.
 */
export async function logoutOneSignalUser({
  pluginOverride = null,
  isNativeOverride = null,
} = {}) {
  lastExternalId = '';
  lastTaggedRole = '';
  pendingExternalId = null;
  pendingRole = null;

  if (!isNativePlatform(isNativeOverride)) {
    return { supported: false, loggedOut: false };
  }

  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin || typeof plugin.logout !== 'function') {
    return { supported: false, loggedOut: false };
  }

  try {
    plugin.logout();
    return { supported: true, loggedOut: true };
  } catch {
    return { supported: true, loggedOut: false };
  }
}

/**
 * Reads live OneSignal native notification permission and push subscription diagnostics.
 */
export async function getOneSignalDiagnostics({
  appId = ONESIGNAL_APP_ID,
  pluginOverride = null,
  isNativeOverride = null,
} = {}) {
  const isNative = isNativePlatform(isNativeOverride);
  if (!isNative) {
    return {
      supported: false,
      initialized: false,
      permissionGranted: false,
      optedIn: false,
      subscriptionId: '',
      tokenPresent: false,
    };
  }

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin) {
    return {
      supported: true,
      initialized: false,
      permissionGranted: false,
      optedIn: false,
      subscriptionId: '',
      tokenPresent: false,
    };
  }

  try {
    if (cleanAppId && initializedAppId !== cleanAppId) {
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }

    let permissionGranted = false;
    if (typeof plugin.Notifications?.getPermissionAsync === 'function') {
      permissionGranted = Boolean(await plugin.Notifications.getPermissionAsync());
    } else if (typeof plugin.Notifications?.hasPermission === 'function') {
      permissionGranted = Boolean(plugin.Notifications.hasPermission());
    }

    let subscriptionId = '';
    if (typeof plugin.User?.pushSubscription?.getIdAsync === 'function') {
      const id = await plugin.User.pushSubscription.getIdAsync();
      subscriptionId = id ? String(id).trim() : '';
    }

    let optedIn = false;
    if (typeof plugin.User?.pushSubscription?.getOptedInAsync === 'function') {
      optedIn = Boolean(await plugin.User.pushSubscription.getOptedInAsync());
    }

    let tokenPresent = false;
    if (typeof plugin.User?.pushSubscription?.getTokenAsync === 'function') {
      const token = await plugin.User.pushSubscription.getTokenAsync();
      tokenPresent = Boolean(token && String(token).trim());
    }

    return {
      supported: true,
      initialized: true,
      permissionGranted,
      optedIn,
      subscriptionId,
      tokenPresent,
    };
  } catch {
    return {
      supported: true,
      initialized: Boolean(initializedAppId),
      permissionGranted: false,
      optedIn: false,
      subscriptionId: '',
      tokenPresent: false,
    };
  }
}

/**
 * Re-triggers Android notification permission prompt (with settings fallback) and push opt-in,
 * then returns updated OneSignal diagnostic state.
 */
export async function enableOneSignalNotifications({
  appId = ONESIGNAL_APP_ID,
  pluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return getOneSignalDiagnostics({ appId, pluginOverride, isNativeOverride });
  }

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin) {
    return getOneSignalDiagnostics({ appId: cleanAppId, pluginOverride, isNativeOverride });
  }

  try {
    if (cleanAppId && initializedAppId !== cleanAppId) {
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }

    if (typeof plugin.Notifications?.requestPermission === 'function') {
      permissionRequested = true;
      await plugin.Notifications.requestPermission(true);
    }

    if (typeof plugin.User?.pushSubscription?.optIn === 'function') {
      plugin.User.pushSubscription.optIn();
    }
  } catch {
    // Still read current diagnostics below to display accurate state
  }

  return getOneSignalDiagnostics({ appId: cleanAppId, pluginOverride, isNativeOverride });
}

/**
 * Subscribes to OneSignal permission and push subscription changes so diagnostic UI stays live.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeOneSignalDiagnostics(
  onChange,
  { pluginOverride = null, isNativeOverride = null } = {}
) {
  if (!isNativePlatform(isNativeOverride) || typeof onChange !== 'function') {
    return () => {};
  }

  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin) {
    return () => {};
  }

  const handlePermissionChange = (granted) => {
    onChange({ permissionGranted: Boolean(granted) });
  };
  const handleSubscriptionChange = (event) => {
    const current = event?.current || {};
    onChange({
      subscriptionId: current.id ? String(current.id).trim() : '',
      optedIn: Boolean(current.optedIn),
      tokenPresent: Boolean(current.token && String(current.token).trim()),
    });
  };

  try {
    if (typeof plugin.Notifications?.addEventListener === 'function') {
      plugin.Notifications.addEventListener('permissionChange', handlePermissionChange);
    }
    if (typeof plugin.User?.pushSubscription?.addEventListener === 'function') {
      plugin.User.pushSubscription.addEventListener('change', handleSubscriptionChange);
    }
  } catch {
    return () => {};
  }

  return () => {
    try {
      if (typeof plugin.Notifications?.removeEventListener === 'function') {
        plugin.Notifications.removeEventListener('permissionChange', handlePermissionChange);
      }
      if (typeof plugin.User?.pushSubscription?.removeEventListener === 'function') {
        plugin.User.pushSubscription.removeEventListener('change', handleSubscriptionChange);
      }
    } catch {
      // Ignore cleanup errors on teardown
    }
  };
}
