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
});
