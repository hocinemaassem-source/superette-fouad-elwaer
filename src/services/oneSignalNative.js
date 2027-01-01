import { Capacitor } from '@capacitor/core';
import { ONESIGNAL_APP_ID } from '../config/appConfig';

let initializedAppId = '';
let permissionRequested = false;
let lastTaggedRole = '';
let lastExternalId = '';
let waitingForDeviceReady = false;
let pendingRole = null;
let pendingExternalId = null;

function resolveOneSignalPlugin(pluginOverride = null) {
  if (pluginOverride) return pluginOverride;
  if (typeof window === 'undefined') return null;
  return window.plugins?.OneSignal || window.OneSignal || null;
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
 * and tags the device with the user's role (`owner` | `staff`).
 * Safely no-ops on web or when the native bridge is not yet ready.
 */
export async function initOneSignalNative({
  appId = ONESIGNAL_APP_ID,
  role = null,
  externalId = null,
  pluginOverride = null,
  isNativeOverride = null,
} = {}) {
  const isNative =
    isNativeOverride !== null ? Boolean(isNativeOverride) : Capacitor.isNativePlatform();
  if (!isNative) {
    return { supported: false, initialized: false };
  }

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!cleanAppId || !plugin || typeof plugin.initialize !== 'function') {
    if (role) pendingRole = role;
    if (externalId) pendingExternalId = externalId;
    if (!pluginOverride && !waitingForDeviceReady && typeof document !== 'undefined') {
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
            appId: cleanAppId,
            role: nextRole,
            externalId: nextExternalId,
          });
        },
        { once: true }
      );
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
      permissionGranted = await plugin.Notifications.requestPermission(true);
    }

    if (typeof plugin.User?.pushSubscription?.optIn === 'function') {
      plugin.User.pushSubscription.optIn();
    }

    const cleanExternalId = externalId ? String(externalId).trim() : '';
    if (cleanExternalId && cleanExternalId !== lastExternalId && typeof plugin.login === 'function') {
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
 * Convenience helper to ensure initialization and update the device's `role` tag on login.
 */
export async function tagOneSignalUserRole(role, externalId = null) {
  return initOneSignalNative({ role, externalId });
}
