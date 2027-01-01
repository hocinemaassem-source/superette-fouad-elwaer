import { Capacitor, registerPlugin } from '@capacitor/core';
import { ONESIGNAL_APP_ID } from '../config/appConfig';

const FcmDiagnostics = registerPlugin('FcmDiagnostics');

const ONESIGNAL_VERBOSE_LOG_LEVEL = 6;

let initializedAppId = '';
let permissionRequested = false;
let lastTaggedRole = '';
let lastExternalId = '';
let lastError = '';
let waitingForDeviceReady = false;
let waitingForListenerDeviceReady = false;
let pendingRole = null;
let pendingExternalId = null;
let boundPlugin = null;
let boundPermissionHandler = null;
let boundSubscriptionHandler = null;

const diagnosticSubscribers = new Set();

let latestDiagnostics = {
  pluginDetected: false,
  permissionGranted: false,
  optedIn: false,
  subscriptionId: '',
  tokenPresent: false,
  fcmStatus: '',
  nativeStatus: {
    ok: false,
    id: '',
    token: '',
    optedIn: false,
    error: '',
  },
};

function isNativePlatform(isNativeOverride = null) {
  return isNativeOverride !== null ? Boolean(isNativeOverride) : Capacitor.isNativePlatform();
}

function formatErrorMessage(err) {
  if (!err) return 'Unknown OneSignal error';
  if (typeof err === 'string') return err.trim() || 'Unknown OneSignal error';
  if (typeof err.message === 'string' && err.message.trim()) return err.message.trim();
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function recordError(context, err) {
  const message = `${context}: ${formatErrorMessage(err)}`;
  lastError = message;
  console.error('[OneSignal]', message, err);
  notifySubscribers({ lastError: message });
  return message;
}

function notifySubscribers(partial) {
  if (!partial || diagnosticSubscribers.size === 0) return;
  for (const listener of [...diagnosticSubscribers]) {
    try {
      listener(partial);
    } catch {
      // Ignore individual subscriber errors so other listeners continue receiving updates
    }
  }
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

function setVerboseLogLevel(plugin) {
  if (!plugin || typeof plugin.Debug?.setLogLevel !== 'function') return;
  try {
    // Level 6 = LogLevel.Verbose for Android Logcat debugging of OneSignal/FCM registration
    plugin.Debug.setLogLevel(ONESIGNAL_VERBOSE_LOG_LEVEL);
  } catch (err) {
    recordError('setLogLevel', err);
  }
}

function ensureInternalListeners(plugin) {
  if (!plugin || boundPlugin === plugin) return;

  detachInternalListeners();

  boundPermissionHandler = (granted) => {
    const permissionGranted = Boolean(granted);
    latestDiagnostics = { ...latestDiagnostics, permissionGranted };
    notifySubscribers({ permissionGranted });
  };

  boundSubscriptionHandler = (event) => {
    const current = event?.current || {};
    const update = {
      subscriptionId: current.id ? String(current.id).trim() : '',
      optedIn: Boolean(current.optedIn),
      tokenPresent: Boolean(current.token && String(current.token).trim()),
    };
    latestDiagnostics = { ...latestDiagnostics, ...update };
    notifySubscribers(update);
  };

  let attachedAny = false;
  if (typeof plugin.Notifications?.addEventListener === 'function') {
    try {
      plugin.Notifications.addEventListener('permissionChange', boundPermissionHandler);
      attachedAny = true;
    } catch (err) {
      boundPermissionHandler = null;
      recordError('addPermissionListener', err);
    }
  }
  if (typeof plugin.User?.pushSubscription?.addEventListener === 'function') {
    try {
      plugin.User.pushSubscription.addEventListener('change', boundSubscriptionHandler);
      attachedAny = true;
    } catch (err) {
      boundSubscriptionHandler = null;
      recordError('addSubscriptionListener', err);
    }
  }
  if (attachedAny) {
    boundPlugin = plugin;
  }
}

function detachInternalListeners() {
  if (!boundPlugin) return;
  try {
    if (
      boundPermissionHandler &&
      typeof boundPlugin.Notifications?.removeEventListener === 'function'
    ) {
      boundPlugin.Notifications.removeEventListener('permissionChange', boundPermissionHandler);
    }
    if (
      boundSubscriptionHandler &&
      typeof boundPlugin.User?.pushSubscription?.removeEventListener === 'function'
    ) {
      boundPlugin.User.pushSubscription.removeEventListener('change', boundSubscriptionHandler);
    }
  } catch {
    // Ignore cleanup errors on teardown
  } finally {
    boundPlugin = null;
    boundPermissionHandler = null;
    boundSubscriptionHandler = null;
  }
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

function scheduleListenerBindOnDeviceReady() {
  if (waitingForListenerDeviceReady || typeof document === 'undefined') return;
  waitingForListenerDeviceReady = true;
  document.addEventListener(
    'deviceready',
    () => {
      waitingForListenerDeviceReady = false;
      const plugin = resolveOneSignalPlugin();
      if (plugin) {
        ensureInternalListeners(plugin);
        void getOneSignalDiagnostics().then((status) => {
          notifySubscribers(status);
        });
      }
    },
    { once: true }
  );
}

/**
 * Resets module state (used in unit tests).
 */
export function resetOneSignalNativeState() {
  detachInternalListeners();
  diagnosticSubscribers.clear();
  initializedAppId = '';
  permissionRequested = false;
  lastTaggedRole = '';
  lastExternalId = '';
  lastError = '';
  waitingForDeviceReady = false;
  waitingForListenerDeviceReady = false;
  pendingRole = null;
  pendingExternalId = null;
  latestDiagnostics = {
    pluginDetected: false,
    permissionGranted: false,
    optedIn: false,
    subscriptionId: '',
    tokenPresent: false,
    fcmStatus: '',
    nativeStatus: {
      ok: false,
      id: '',
      token: '',
      optedIn: false,
      error: '',
    },
  };
}

/**
 * Automatically initializes the OneSignal Cordova native SDK on Android,
 * enables verbose Logcat logging, listens for push subscription changes,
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
    return { supported: false, pluginDetected: false, initialized: false, lastError: '' };
  }

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!cleanAppId || !plugin) {
    if (!pluginOverride) {
      scheduleInitOnDeviceReady({ appId: cleanAppId, role, externalId });
    }
    return {
      supported: false,
      pluginDetected: Boolean(plugin),
      initialized: false,
      lastError,
    };
  }

  try {
    if (initializedAppId !== cleanAppId) {
      lastError = '';
      setVerboseLogLevel(plugin);
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }

    ensureInternalListeners(plugin);

    let permissionGranted = null;
    if (!permissionRequested && typeof plugin.Notifications?.requestPermission === 'function') {
      permissionRequested = true;
      try {
        permissionGranted = Boolean(await plugin.Notifications.requestPermission(true));
        latestDiagnostics = { ...latestDiagnostics, permissionGranted };
        notifySubscribers({ permissionGranted });
      } catch (err) {
        // Allow retry if the prompt failed transiently; do not block optIn/login/addTag
        permissionRequested = false;
        recordError('requestPermission', err);
      }
    }

    if (typeof plugin.User?.pushSubscription?.optIn === 'function') {
      try {
        plugin.User.pushSubscription.optIn();
      } catch (err) {
        recordError('optIn', err);
      }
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
      pluginDetected: true,
      initialized: true,
      permissionGranted,
      role: cleanRole || lastTaggedRole || null,
      lastError,
    };
  } catch (err) {
    const message = recordError('initialize', err);
    return { supported: true, pluginDetected: true, initialized: false, lastError: message };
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
  } catch (err) {
    recordError('logout', err);
    return { supported: true, loggedOut: false };
  }
}

/**
 * Calls the native Android FcmDiagnostics Capacitor plugin to invoke
 * FirebaseMessaging.getInstance().getToken() directly and return
 * `"FCM OK: <prefix>..."` or `"FCM ERROR: <message>"`.
 */
export async function checkNativeFcmStatus({
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return '';
  }

  const plugin = fcmPluginOverride || FcmDiagnostics;
  if (!plugin || typeof plugin.getFcmStatus !== 'function') {
    return 'FCM ERROR: FcmDiagnostics native plugin unavailable';
  }

  try {
    const res = await plugin.getFcmStatus();
    if (res && typeof res.status === 'string' && res.status.trim()) {
      return res.status.trim();
    }
    return 'FCM ERROR: Empty FCM diagnostic response';
  } catch (err) {
    return `FCM ERROR: ${formatErrorMessage(err)}`;
  }
}

function createEmptyNativeStatus(error = '') {
  return {
    ok: false,
    id: '',
    token: '',
    optedIn: false,
    error,
  };
}

function normalizeNativeOneSignalStatus(res) {
  if (!res || typeof res !== 'object') {
    return createEmptyNativeStatus('Empty native OneSignal diagnostic response');
  }
  return {
    ok: Boolean(res.ok),
    id: res.id ? String(res.id).trim() : '',
    token: res.token ? String(res.token).trim() : '',
    optedIn: Boolean(res.optedIn),
    error: res.error ? String(res.error).trim() : '',
  };
}

/**
 * Calls the native Android FcmDiagnostics Capacitor plugin to read
 * OneSignal.getUser().getPushSubscription().{getId,getToken,getOptedIn}() directly.
 */
export async function getNativeOneSignalStatus({
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return createEmptyNativeStatus('');
  }

  const plugin = fcmPluginOverride || FcmDiagnostics;
  if (!plugin || typeof plugin.getNativeOneSignalStatus !== 'function') {
    return createEmptyNativeStatus('Native OneSignal diagnostics unavailable');
  }

  try {
    const res = await plugin.getNativeOneSignalStatus();
    return normalizeNativeOneSignalStatus(res);
  } catch (err) {
    return createEmptyNativeStatus(formatErrorMessage(err));
  }
}

/**
 * Calls the native Android FcmDiagnostics Capacitor plugin to execute
 * OneSignal.getUser().getPushSubscription().optIn() and
 * OneSignal.getNotifications().requestPermission(true, Continue.none()) directly.
 */
export async function forceNativeOneSignalOptIn({
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return createEmptyNativeStatus('');
  }

  const plugin = fcmPluginOverride || FcmDiagnostics;
  if (!plugin || typeof plugin.forceNativeOneSignalOptIn !== 'function') {
    return createEmptyNativeStatus('Native OneSignal opt-in unavailable');
  }

  try {
    const res = await plugin.forceNativeOneSignalOptIn();
    return normalizeNativeOneSignalStatus(res);
  } catch (err) {
    return createEmptyNativeStatus(formatErrorMessage(err));
  }
}

/**
 * Calls the native Android FcmDiagnostics Capacitor plugin to read the last
 * OneSignal-filtered logcat lines and report if api.onesignal.com is unreachable.
 */
export async function getOneSignalLogs({
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return { ok: false, logs: '', error: '' };
  }

  const plugin = fcmPluginOverride || FcmDiagnostics;
  if (!plugin || typeof plugin.getOneSignalLogs !== 'function') {
    return { ok: false, logs: '', error: 'Native OneSignal logs unavailable' };
  }

  try {
    const res = await plugin.getOneSignalLogs();
    const logs = res && typeof res.logs === 'string' ? res.logs.trim() : '';
    const error = res && typeof res.error === 'string' ? res.error.trim() : '';
    return {
      ok: Boolean(res?.ok),
      logs,
      error,
    };
  } catch (err) {
    const message = formatErrorMessage(err);
    return {
      ok: false,
      logs: `LOGCAT ERROR: ${message}`,
      error: message,
    };
  }
}

/**
 * Reads live OneSignal native notification permission, push subscription ID,
 * FCM token presence, native FCM getToken status, direct native OneSignal SDK status,
 * opt-in status, and last recorded error.
 */
export async function getOneSignalDiagnostics({
  appId = ONESIGNAL_APP_ID,
  pluginOverride = null,
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  const isNative = isNativePlatform(isNativeOverride);
  if (!isNative) {
    return {
      supported: false,
      pluginDetected: false,
      initialized: false,
      permissionGranted: false,
      optedIn: false,
      subscriptionId: '',
      tokenPresent: false,
      fcmStatus: '',
      nativeStatus: createEmptyNativeStatus(''),
      lastError: '',
    };
  }

  const [fcmStatus, nativeStatus] = await Promise.all([
    checkNativeFcmStatus({ fcmPluginOverride, isNativeOverride }),
    getNativeOneSignalStatus({ fcmPluginOverride, isNativeOverride }),
  ]);
  latestDiagnostics = { ...latestDiagnostics, fcmStatus, nativeStatus };

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin) {
    return {
      supported: true,
      pluginDetected: false,
      initialized: false,
      permissionGranted: latestDiagnostics.permissionGranted,
      optedIn: latestDiagnostics.optedIn,
      subscriptionId: latestDiagnostics.subscriptionId,
      tokenPresent: latestDiagnostics.tokenPresent,
      fcmStatus,
      nativeStatus,
      lastError: lastError || 'OneSignal Cordova plugin not ready yet',
    };
  }

  try {
    if (cleanAppId && initializedAppId !== cleanAppId) {
      setVerboseLogLevel(plugin);
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }

    ensureInternalListeners(plugin);

    let permissionGranted = latestDiagnostics.permissionGranted;
    try {
      if (typeof plugin.Notifications?.getPermissionAsync === 'function') {
        permissionGranted = Boolean(await plugin.Notifications.getPermissionAsync());
      } else if (typeof plugin.Notifications?.hasPermission === 'function') {
        permissionGranted = Boolean(plugin.Notifications.hasPermission());
      }
    } catch (err) {
      recordError('getPermissionAsync', err);
    }

    let subscriptionId = '';
    try {
      if (typeof plugin.User?.pushSubscription?.getIdAsync === 'function') {
        const id = await plugin.User.pushSubscription.getIdAsync();
        subscriptionId = id ? String(id).trim() : '';
      }
    } catch (err) {
      recordError('getIdAsync', err);
    }

    let optedIn = false;
    try {
      if (typeof plugin.User?.pushSubscription?.getOptedInAsync === 'function') {
        optedIn = Boolean(await plugin.User.pushSubscription.getOptedInAsync());
      }
    } catch (err) {
      recordError('getOptedInAsync', err);
    }

    let tokenPresent = false;
    try {
      if (typeof plugin.User?.pushSubscription?.getTokenAsync === 'function') {
        const token = await plugin.User.pushSubscription.getTokenAsync();
        tokenPresent = Boolean(token && String(token).trim());
      }
    } catch (err) {
      recordError('getTokenAsync', err);
    }

    latestDiagnostics = {
      pluginDetected: true,
      permissionGranted,
      optedIn,
      subscriptionId,
      tokenPresent,
      fcmStatus,
      nativeStatus,
    };

    return {
      supported: true,
      pluginDetected: true,
      initialized: true,
      permissionGranted,
      optedIn,
      subscriptionId,
      tokenPresent,
      fcmStatus,
      nativeStatus,
      lastError,
    };
  } catch (err) {
    const message = recordError('diagnostics', err);
    return {
      supported: true,
      pluginDetected: true,
      initialized: Boolean(initializedAppId),
      permissionGranted: latestDiagnostics.permissionGranted,
      optedIn: latestDiagnostics.optedIn,
      subscriptionId: latestDiagnostics.subscriptionId,
      tokenPresent: latestDiagnostics.tokenPresent,
      fcmStatus,
      nativeStatus,
      lastError: message,
    };
  }
}

/**
 * Forces native Android OneSignal opt-in + permission request directly via FcmDiagnosticsPlugin,
 * re-runs OneSignal Cordova initialize/permission/opt-in when available,
 * and returns refreshed JS + native diagnostic ID, Token, OptedIn, and FCM status.
 */
export async function enableOneSignalNotifications({
  appId = ONESIGNAL_APP_ID,
  pluginOverride = null,
  fcmPluginOverride = null,
  isNativeOverride = null,
} = {}) {
  if (!isNativePlatform(isNativeOverride)) {
    return getOneSignalDiagnostics({
      appId,
      pluginOverride,
      fcmPluginOverride,
      isNativeOverride,
    });
  }

  lastError = '';
  const forcedNativeStatus = await forceNativeOneSignalOptIn({
    fcmPluginOverride,
    isNativeOverride,
  });

  const cleanAppId = String(appId || ONESIGNAL_APP_ID).trim();
  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (!plugin) {
    lastError = 'OneSignal Cordova plugin not ready yet';
    const next = await getOneSignalDiagnostics({
      appId: cleanAppId,
      pluginOverride,
      fcmPluginOverride,
      isNativeOverride,
    });
    return {
      ...next,
      nativeStatus: next.nativeStatus?.ok ? next.nativeStatus : forcedNativeStatus,
    };
  }

  try {
    setVerboseLogLevel(plugin);
    if (cleanAppId) {
      plugin.initialize(cleanAppId);
      initializedAppId = cleanAppId;
    }
    ensureInternalListeners(plugin);
  } catch (err) {
    recordError('initialize', err);
  }

  try {
    if (typeof plugin.Notifications?.requestPermission === 'function') {
      permissionRequested = true;
      const granted = Boolean(await plugin.Notifications.requestPermission(true));
      latestDiagnostics = { ...latestDiagnostics, permissionGranted: granted };
    }
  } catch (err) {
    permissionRequested = false;
    recordError('requestPermission', err);
  }

  try {
    if (typeof plugin.User?.pushSubscription?.optIn === 'function') {
      plugin.User.pushSubscription.optIn();
    }
  } catch (err) {
    recordError('optIn', err);
  }

  const next = await getOneSignalDiagnostics({
    appId: cleanAppId,
    pluginOverride,
    fcmPluginOverride,
    isNativeOverride,
  });
  return {
    ...next,
    nativeStatus: next.nativeStatus?.ok ? next.nativeStatus : forcedNativeStatus,
  };
}

/**
 * Subscribes to OneSignal permission, push subscription, and error changes so diagnostic UI stays live.
 * Safely defers native listener binding until `deviceready` if the Cordova bridge is not ready yet.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeOneSignalDiagnostics(
  onChange,
  { pluginOverride = null, isNativeOverride = null } = {}
) {
  if (!isNativePlatform(isNativeOverride) || typeof onChange !== 'function') {
    return () => {};
  }

  diagnosticSubscribers.add(onChange);

  const plugin = resolveOneSignalPlugin(pluginOverride);
  if (plugin) {
    ensureInternalListeners(plugin);
  } else if (!pluginOverride) {
    scheduleListenerBindOnDeviceReady();
  }

  return () => {
    diagnosticSubscribers.delete(onChange);
  };
}
