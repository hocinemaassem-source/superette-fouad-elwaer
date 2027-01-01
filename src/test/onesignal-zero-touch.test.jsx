import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('OneSignal Zero-Touch Delivery & Native CapacitorHttp Regression', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete window.plugins;
    delete window.OneSignal;
    delete window.Capacitor;
  });

  afterEach(() => {
    delete window.plugins;
    delete window.OneSignal;
    delete window.Capacitor;
  });

  it('embeds ONESIGNAL_APP_ID in appConfig and reads ONESIGNAL_REST_API_KEY from env (not hardcoded)', async () => {
    const appConfig = await import('../config/appConfig');
    expect(appConfig.ONESIGNAL_APP_ID).toBe('cea91871-c9c5-484c-b19d-21fa5c9930cb');
    expect(typeof appConfig.ONESIGNAL_REST_API_KEY).toBe('string');
  });

  it('uses CapacitorHttp.post on native Android instead of browser fetch (fixes Failed to fetch CORS error)', async () => {
    const { sendOneSignalPush } = await import('../services/notifier');
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const mockCapPost = vi.fn().mockResolvedValue({
      status: 200,
      data: { id: 'notif-123', recipients: 2 },
    });
    const fakeKey = 'os_v2_app_unit_test_dummy_key';

    const res = await sendOneSignalPush({
      restKey: fakeKey,
      title: '🔔 فاتورة مورد',
      body: 'المبلغ 5000 دج',
      fetchImpl: mockFetch,
      capacitorHttpImpl: { post: mockCapPost },
      isNativeOverride: true,
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockCapPost).toHaveBeenCalledWith({
      url: 'https://api.onesignal.com/notifications',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${fakeKey}`,
      },
      data: {
        app_id: 'cea91871-c9c5-484c-b19d-21fa5c9930cb',
        included_segments: ['Total Subscriptions'],
        headings: { ar: '🔔 فاتورة مورد', en: '🔔 فاتورة مورد' },
        contents: { ar: 'المبلغ 5000 دج', en: 'المبلغ 5000 دج' },
      },
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.noSubscribedPlayers).toBe(false);
  });

  it('dispatches OneSignal automatically in notifyOperation via CapacitorHttp when configured', async () => {
    const { notifyOperation } = await import('../services/notifier');
    const mockCapPost = vi.fn().mockResolvedValue({
      status: 200,
      data: { id: 'notif-auto' },
    });

    const res = await notifyOperation(
      {
        operationLabel: 'مصروف جديد',
        staffName: 'أحمد',
        amount: 1200,
        details: 'خبز',
      },
      {
        settingsOverride: { oneSignalRestKey: 'os_v2_app_unit_test_dummy_key' },
        fetchImpl: null,
        capacitorHttpImpl: { post: mockCapPost },
        isNativeOverride: true,
      }
    );

    expect(res.dispatched).toBe(true);
    expect(mockCapPost).toHaveBeenCalledTimes(1);
    const osResult = res.results[1]?.value;
    expect(osResult?.ok).toBe(true);
  });

  it('auto-initializes native OneSignal plugin, requests Android 13+ permission, and tags user role', async () => {
    const { initOneSignalNative, resetOneSignalNativeState } = await import(
      '../services/oneSignalNative'
    );
    resetOneSignalNativeState();

    const mockPlugin = {
      initialize: vi.fn(),
      login: vi.fn(),
      Notifications: {
        requestPermission: vi.fn().mockResolvedValue(true),
      },
      User: {
        addTag: vi.fn(),
        pushSubscription: {
          optIn: vi.fn(),
        },
      },
    };

    const first = await initOneSignalNative({
      role: 'owner',
      externalId: 'uid-owner-1',
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });

    expect(first.initialized).toBe(true);
    expect(mockPlugin.initialize).toHaveBeenCalledWith('cea91871-c9c5-484c-b19d-21fa5c9930cb');
    expect(mockPlugin.Notifications.requestPermission).toHaveBeenCalledWith(true);
    expect(mockPlugin.User.pushSubscription.optIn).toHaveBeenCalledTimes(1);
    expect(mockPlugin.User.addTag).toHaveBeenCalledWith('role', 'owner');
    expect(mockPlugin.login).toHaveBeenCalledWith('uid-owner-1');

    // Subsequent role update must NOT re-initialize SDK or re-prompt permission
    await initOneSignalNative({
      role: 'staff',
      externalId: 'uid-staff-2',
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });

    expect(mockPlugin.initialize).toHaveBeenCalledTimes(1);
    expect(mockPlugin.Notifications.requestPermission).toHaveBeenCalledTimes(1);
    expect(mockPlugin.User.addTag).toHaveBeenCalledWith('role', 'staff');
    expect(mockPlugin.login).toHaveBeenCalledWith('uid-staff-2');
  });

  it('resolves Cordova CJS module namespace window.OneSignal.default and logs out cleanly', async () => {
    const {
      initOneSignalNative,
      logoutOneSignalUser,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const mockPlugin = {
      initialize: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      Notifications: {
        requestPermission: vi.fn().mockRejectedValue(new Error('Dialog interrupted')),
      },
      User: {
        addTag: vi.fn(),
        pushSubscription: {
          optIn: vi.fn(),
        },
      },
    };
    window.OneSignal = { default: mockPlugin };

    const res = await initOneSignalNative({
      role: 'owner',
      externalId: 'uid-owner-1',
      isNativeOverride: true,
    });

    // Even when requestPermission throws, optIn, login, and addTag still execute
    expect(res.initialized).toBe(true);
    expect(mockPlugin.initialize).toHaveBeenCalledWith('cea91871-c9c5-484c-b19d-21fa5c9930cb');
    expect(mockPlugin.User.pushSubscription.optIn).toHaveBeenCalledTimes(1);
    expect(mockPlugin.login).toHaveBeenCalledWith('uid-owner-1');
    expect(mockPlugin.User.addTag).toHaveBeenCalledWith('role', 'owner');

    const out = await logoutOneSignalUser({ isNativeOverride: true });
    expect(out.loggedOut).toBe(true);
    expect(mockPlugin.logout).toHaveBeenCalledTimes(1);

    // After logout, signing back in with the same UID calls login again
    await initOneSignalNative({
      role: 'owner',
      externalId: 'uid-owner-1',
      isNativeOverride: true,
    });
    expect(mockPlugin.login).toHaveBeenCalledTimes(2);
    expect(mockPlugin.Notifications.requestPermission).toHaveBeenCalledTimes(2);
  });

  it('reads diagnostics and re-triggers requestPermission(true) + optIn() on enableOneSignalNotifications', async () => {
    const {
      getOneSignalDiagnostics,
      enableOneSignalNotifications,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    let granted = false;
    let subId = null;
    const mockPlugin = {
      initialize: vi.fn(),
      Notifications: {
        getPermissionAsync: vi.fn(async () => granted),
        requestPermission: vi.fn(async () => {
          granted = true;
          return true;
        }),
      },
      User: {
        pushSubscription: {
          getIdAsync: vi.fn(async () => subId),
          getOptedInAsync: vi.fn(async () => Boolean(subId)),
          getTokenAsync: vi.fn(async () => (subId ? 'fcm-token-abc' : null)),
          optIn: vi.fn(() => {
            subId = 'sub-uuid-999';
          }),
        },
      },
    };

    const before = await getOneSignalDiagnostics({
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });
    expect(before.permissionGranted).toBe(false);
    expect(before.subscriptionId).toBe('');

    const after = await enableOneSignalNotifications({
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });
    expect(mockPlugin.initialize).toHaveBeenCalledWith('cea91871-c9c5-484c-b19d-21fa5c9930cb');
    expect(mockPlugin.Notifications.requestPermission).toHaveBeenCalledWith(true);
    expect(mockPlugin.User.pushSubscription.optIn).toHaveBeenCalledTimes(1);
    expect(after.permissionGranted).toBe(true);
    expect(after.subscriptionId).toBe('sub-uuid-999');
    expect(after.optedIn).toBe(true);
    expect(after.tokenPresent).toBe(true);
    expect(after.lastError).toBe('');
  });

  it('sets Debug.setLogLevel(6) before initialize and re-runs initialize on enableOneSignalNotifications', async () => {
    const {
      initOneSignalNative,
      enableOneSignalNotifications,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const callOrder = [];
    const mockPlugin = {
      Debug: {
        setLogLevel: vi.fn((level) => callOrder.push(`log:${level}`)),
      },
      initialize: vi.fn(() => callOrder.push('init')),
      Notifications: {
        getPermissionAsync: vi.fn(async () => true),
        requestPermission: vi.fn(async () => {
          callOrder.push('perm');
          return true;
        }),
      },
      User: {
        pushSubscription: {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          getIdAsync: vi.fn(async () => 'sub-123'),
          getOptedInAsync: vi.fn(async () => true),
          getTokenAsync: vi.fn(async () => 'fcm-tok-123'),
          optIn: vi.fn(() => callOrder.push('optIn')),
        },
      },
    };

    await initOneSignalNative({ pluginOverride: mockPlugin, isNativeOverride: true });
    expect(callOrder.slice(0, 4)).toEqual(['log:6', 'init', 'perm', 'optIn']);

    await enableOneSignalNotifications({ pluginOverride: mockPlugin, isNativeOverride: true });
    expect(mockPlugin.initialize).toHaveBeenCalledTimes(2);
    expect(mockPlugin.Notifications.requestPermission).toHaveBeenCalledTimes(2);
    expect(mockPlugin.User.pushSubscription.optIn).toHaveBeenCalledTimes(2);
    expect(mockPlugin.Debug.setLogLevel).toHaveBeenCalledWith(6);
  });

  it('delivers pushSubscription change events even when subscribed before deviceready and records lastError', async () => {
    const {
      subscribeOneSignalDiagnostics,
      getOneSignalDiagnostics,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const updates = [];
    const unsubscribe = subscribeOneSignalDiagnostics((u) => updates.push(u), {
      isNativeOverride: true,
    });

    let changeHandler = null;
    const mockPlugin = {
      Debug: { setLogLevel: vi.fn() },
      initialize: vi.fn(),
      Notifications: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        getPermissionAsync: vi.fn(async () => true),
      },
      User: {
        pushSubscription: {
          addEventListener: vi.fn((event, handler) => {
            if (event === 'change') changeHandler = handler;
          }),
          removeEventListener: vi.fn(),
          getIdAsync: vi.fn(async () => null),
          getOptedInAsync: vi.fn(async () => false),
          getTokenAsync: vi.fn(async () => {
            throw new Error('FCM service unavailable');
          }),
        },
      },
    };

    window.plugins = { OneSignal: mockPlugin };
    document.dispatchEvent(new Event('deviceready'));

    await vi.waitFor(() => {
      expect(typeof changeHandler).toBe('function');
    });

    changeHandler({
      current: { id: 'sub-live-777', token: 'tok-live-abc', optedIn: true },
    });

    expect(
      updates.some(
        (u) => u.subscriptionId === 'sub-live-777' && u.tokenPresent === true && u.optedIn === true
      )
    ).toBe(true);

    const diag = await getOneSignalDiagnostics({
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });
    expect(diag.pluginDetected).toBe(true);
    expect(diag.lastError).toContain('FCM service unavailable');

    unsubscribe();
  });

  it('reports pluginDetected accurately and still binds pushSubscription change listener if permission listener throws', async () => {
    const {
      getOneSignalDiagnostics,
      subscribeOneSignalDiagnostics,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const missing = await getOneSignalDiagnostics({ isNativeOverride: true });
    expect(missing.supported).toBe(true);
    expect(missing.pluginDetected).toBe(false);
    expect(missing.lastError).toContain('OneSignal Cordova plugin not ready yet');

    const updates = [];
    const unsubscribe = subscribeOneSignalDiagnostics((u) => updates.push(u), {
      isNativeOverride: true,
    });

    let changeHandler = null;
    const mockPlugin = {
      Debug: { setLogLevel: vi.fn() },
      initialize: vi.fn(),
      Notifications: {
        addEventListener: vi.fn(() => {
          throw new Error('permission listener failed');
        }),
        getPermissionAsync: vi.fn(async () => true),
      },
      User: {
        pushSubscription: {
          addEventListener: vi.fn((event, handler) => {
            if (event === 'change') changeHandler = handler;
          }),
          removeEventListener: vi.fn(),
          getIdAsync: vi.fn(async () => 'sub-ok-1'),
          getOptedInAsync: vi.fn(async () => true),
          getTokenAsync: vi.fn(async () => 'tok-ok-1'),
        },
      },
    };

    const diag = await getOneSignalDiagnostics({
      pluginOverride: mockPlugin,
      isNativeOverride: true,
    });
    expect(diag.pluginDetected).toBe(true);
    expect(diag.lastError).toContain('permission listener failed');
    expect(typeof changeHandler).toBe('function');

    changeHandler({
      current: { id: 'sub-ok-2', token: 'tok-ok-2', optedIn: true },
    });
    expect(
      updates.some(
        (u) => u.subscriptionId === 'sub-ok-2' && u.tokenPresent === true && u.optedIn === true
      )
    ).toBe(true);

    unsubscribe();
  });

  it('verifies google-services.json, Gradle FCM plugin, and MainActivity native OneSignal init', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const gsPath = path.join(root, 'android/app/google-services.json');
    expect(fs.existsSync(gsPath)).toBe(true);
    const gsJson = JSON.parse(fs.readFileSync(gsPath, 'utf8'));
    expect(gsJson.project_info?.project_id).toBe('superette-fouad-elwaer-72abf');
    const pkgNames = (gsJson.client || []).map(
      (c) => c.client_info?.android_client_info?.package_name
    );
    expect(pkgNames).toContain('com.fouadelwaer.superette');

    const rootGradle = fs.readFileSync(path.join(root, 'android/build.gradle'), 'utf8');
    expect(rootGradle).toContain("com.google.gms:google-services:4.4.2");

    const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
    expect(appGradle).toContain('applicationId "com.fouadelwaer.superette"');
    expect(appGradle).toContain("apply plugin: 'com.google.gms.google-services'");

    const manifest = fs.readFileSync(
      path.join(root, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(manifest).toContain('android:name=".SuperetteApplication"');

    const superetteApp = fs.readFileSync(
      path.join(
        root,
        'android/app/src/main/java/com/fouadelwaer/superette/SuperetteApplication.java'
      ),
      'utf8'
    );
    expect(superetteApp).toContain('OneSignal.getDebug().setLogLevel(LogLevel.VERBOSE)');
    expect(superetteApp).toContain('OneSignal.initWithContext(this, ONESIGNAL_APP_ID)');
    expect(superetteApp).toContain('cea91871-c9c5-484c-b19d-21fa5c9930cb');

    const mainActivity = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/fouadelwaer/superette/MainActivity.java'),
      'utf8'
    );
    expect(mainActivity).toContain('registerPlugin(FcmDiagnosticsPlugin.class)');
    expect(mainActivity).toContain('OneSignal.getUser().getPushSubscription().optIn()');

    const fcmPlugin = fs.readFileSync(
      path.join(
        root,
        'android/app/src/main/java/com/fouadelwaer/superette/FcmDiagnosticsPlugin.java'
      ),
      'utf8'
    );
    expect(fcmPlugin).toContain('@CapacitorPlugin(name = "FcmDiagnostics")');
    expect(fcmPlugin).toContain('FirebaseMessaging.getInstance()');
    expect(fcmPlugin).toContain('.getToken()');
    expect(fcmPlugin).toContain('FCM OK: ');
    expect(fcmPlugin).toContain('FCM ERROR: ');
    expect(fcmPlugin).toContain('public void getNativeOneSignalStatus(PluginCall call)');
    expect(fcmPlugin).toContain('OneSignal.getUser().getPushSubscription().getId()');
    expect(fcmPlugin).toContain('OneSignal.getUser().getPushSubscription().getToken()');
    expect(fcmPlugin).toContain('OneSignal.getUser().getPushSubscription().getOptedIn()');
    expect(fcmPlugin).toContain('public void forceNativeOneSignalOptIn(PluginCall call)');
    expect(fcmPlugin).toContain('OneSignal.getUser().getPushSubscription().optIn()');
    expect(fcmPlugin).toContain(
      'OneSignal.getNotifications().requestPermission(true, Continue.none())'
    );
    expect(fcmPlugin).toContain('public void getOneSignalLogs(PluginCall call)');
    expect(fcmPlugin).toContain('Runtime.getRuntime().exec(');
    expect(fcmPlugin).toContain('"logcat", "-d", "-t"');
    expect(fcmPlugin).toContain('https://api.onesignal.com');
  });

  it('fetches and refreshes native FCM diagnostic status in getOneSignalDiagnostics and enableOneSignalNotifications', async () => {
    const {
      checkNativeFcmStatus,
      getOneSignalDiagnostics,
      enableOneSignalNotifications,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const fcmOkPlugin = {
      getFcmStatus: vi.fn().mockResolvedValue({ status: 'FCM OK: abcd12345678...', ok: true }),
    };
    const fcmErrPlugin = {
      getFcmStatus: vi.fn().mockResolvedValue({
        status: 'FCM ERROR: SERVICE_NOT_AVAILABLE',
        ok: false,
      }),
    };
    const fcmThrowPlugin = {
      getFcmStatus: vi.fn().mockRejectedValue(new Error('bridge missing')),
    };

    expect(await checkNativeFcmStatus({ isNativeOverride: false })).toBe('');
    expect(
      await checkNativeFcmStatus({ fcmPluginOverride: fcmOkPlugin, isNativeOverride: true })
    ).toBe('FCM OK: abcd12345678...');
    expect(
      await checkNativeFcmStatus({ fcmPluginOverride: fcmThrowPlugin, isNativeOverride: true })
    ).toBe('FCM ERROR: bridge missing');

    const mockOneSignal = {
      Debug: { setLogLevel: vi.fn() },
      initialize: vi.fn(),
      Notifications: {
        getPermissionAsync: vi.fn(async () => true),
        requestPermission: vi.fn(async () => true),
      },
      User: {
        pushSubscription: {
          getIdAsync: vi.fn(async () => null),
          getOptedInAsync: vi.fn(async () => false),
          getTokenAsync: vi.fn(async () => null),
          optIn: vi.fn(),
        },
      },
    };

    const diagErr = await getOneSignalDiagnostics({
      pluginOverride: mockOneSignal,
      fcmPluginOverride: fcmErrPlugin,
      isNativeOverride: true,
    });
    expect(diagErr.fcmStatus).toBe('FCM ERROR: SERVICE_NOT_AVAILABLE');

    const refreshed = await enableOneSignalNotifications({
      pluginOverride: mockOneSignal,
      fcmPluginOverride: fcmOkPlugin,
      isNativeOverride: true,
    });
    expect(refreshed.fcmStatus).toBe('FCM OK: abcd12345678...');
    expect(fcmOkPlugin.getFcmStatus).toHaveBeenCalledTimes(2);
  });

  it('reads native OneSignal SDK status and triggers forceNativeOneSignalOptIn even when Cordova plugin is missing', async () => {
    const {
      getNativeOneSignalStatus,
      forceNativeOneSignalOptIn,
      getOneSignalDiagnostics,
      enableOneSignalNotifications,
      resetOneSignalNativeState,
    } = await import('../services/oneSignalNative');
    resetOneSignalNativeState();

    const nativePlugin = {
      getFcmStatus: vi.fn().mockResolvedValue({ status: 'FCM OK: fcm123456789...', ok: true }),
      getNativeOneSignalStatus: vi.fn().mockResolvedValue({
        ok: true,
        id: 'native-sub-id-42',
        token: 'native-fcm-token-xyz',
        optedIn: true,
        error: '',
      }),
      forceNativeOneSignalOptIn: vi.fn().mockResolvedValue({
        ok: true,
        id: 'native-sub-id-42',
        token: 'native-fcm-token-xyz',
        optedIn: true,
        error: '',
      }),
    };

    const webStatus = await getNativeOneSignalStatus({
      fcmPluginOverride: nativePlugin,
      isNativeOverride: false,
    });
    expect(webStatus).toEqual({ ok: false, id: '', token: '', optedIn: false, error: '' });
    expect(nativePlugin.getNativeOneSignalStatus).not.toHaveBeenCalled();

    const directStatus = await getNativeOneSignalStatus({
      fcmPluginOverride: nativePlugin,
      isNativeOverride: true,
    });
    expect(directStatus).toEqual({
      ok: true,
      id: 'native-sub-id-42',
      token: 'native-fcm-token-xyz',
      optedIn: true,
      error: '',
    });

    const diagWithoutCordova = await getOneSignalDiagnostics({
      fcmPluginOverride: nativePlugin,
      isNativeOverride: true,
    });
    expect(diagWithoutCordova.pluginDetected).toBe(false);
    expect(diagWithoutCordova.nativeStatus.id).toBe('native-sub-id-42');
    expect(diagWithoutCordova.nativeStatus.token).toBe('native-fcm-token-xyz');
    expect(diagWithoutCordova.nativeStatus.optedIn).toBe(true);

    const enabledWithoutCordova = await enableOneSignalNotifications({
      fcmPluginOverride: nativePlugin,
      isNativeOverride: true,
    });
    expect(nativePlugin.forceNativeOneSignalOptIn).toHaveBeenCalledTimes(1);
    expect(enabledWithoutCordova.nativeStatus.id).toBe('native-sub-id-42');

    const failingPlugin = {
      getNativeOneSignalStatus: vi.fn().mockRejectedValue(new Error('OneSignal not initialized')),
      forceNativeOneSignalOptIn: vi.fn().mockRejectedValue(new Error('optIn failed')),
    };
    expect(
      (
        await getNativeOneSignalStatus({
          fcmPluginOverride: failingPlugin,
          isNativeOverride: true,
        })
      ).error
    ).toBe('OneSignal not initialized');
    expect(
      (
        await forceNativeOneSignalOptIn({
          fcmPluginOverride: failingPlugin,
          isNativeOverride: true,
        })
      ).error
    ).toBe('optIn failed');
  });

  it('fetches OneSignal logcat output safely via getOneSignalLogs on web and native', async () => {
    const { getOneSignalLogs } = await import('../services/oneSignalNative');

    const okPlugin = {
      getOneSignalLogs: vi.fn().mockResolvedValue({
        ok: true,
        logs: 'D/OneSignal: initWithContext succeeded\nE/OneSignal: HTTP 400',
        error: '',
      }),
    };

    expect(
      await getOneSignalLogs({ fcmPluginOverride: okPlugin, isNativeOverride: false })
    ).toEqual({ ok: false, logs: '', error: '' });
    expect(okPlugin.getOneSignalLogs).not.toHaveBeenCalled();

    expect(
      await getOneSignalLogs({ fcmPluginOverride: okPlugin, isNativeOverride: true })
    ).toEqual({
      ok: true,
      logs: 'D/OneSignal: initWithContext succeeded\nE/OneSignal: HTTP 400',
      error: '',
    });

    const missingPlugin = {};
    expect(
      await getOneSignalLogs({ fcmPluginOverride: missingPlugin, isNativeOverride: true })
    ).toEqual({
      ok: false,
      logs: '',
      error: 'Native OneSignal logs unavailable',
    });

    const throwingPlugin = {
      getOneSignalLogs: vi.fn().mockRejectedValue(new Error('logcat denied')),
    };
    expect(
      await getOneSignalLogs({ fcmPluginOverride: throwingPlugin, isNativeOverride: true })
    ).toEqual({
      ok: false,
      logs: 'LOGCAT ERROR: logcat denied',
      error: 'logcat denied',
    });
  });
});
