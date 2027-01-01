import { describe, it, expect, vi } from 'vitest';
import {
  computeRemainingDebt,
  sumTodaysIncomingGoods,
  sumTodaysSupplierPaid,
  sumRemainingSupplierDebt,
  sumTodaysExpenses,
  computeShiftNetSummary,
  EXPENSE_CATEGORIES,
} from '../features/operations/operationsUtils';
import { formatOperationNotification, notifyOperation } from '../services/notifier';
import { sendToGoogleSheetsBackup } from '../services/sheetsBackup';
import { estimateDataUrlBytes } from '../services/imageCompressor';
import { APP_CONFIG } from '../config/appConfig';

describe('Ticket 3 — Daily Store Operations, Dual Notifier & Google Sheets Backup', () => {
  it('computes supplier remainingDebt, todays incoming goods, and total supplier debt accurately', () => {
    expect(computeRemainingDebt(15000, 10000)).toBe(5000);
    expect(computeRemainingDebt(15000, 15000)).toBe(0);

    const today = new Date(2026, 6, 10, 11, 0, 0);
    const yesterday = new Date(2026, 6, 9, 11, 0, 0);
    const invoices = [
      { totalAmount: 20000, paidAmount: 12000, remainingDebt: 8000, createdAt: today },
      { totalAmount: 10000, paidAmount: 10000, remainingDebt: 0, createdAt: today },
      { totalAmount: 5000, paidAmount: 1000, remainingDebt: 4000, createdAt: yesterday },
    ];

    expect(sumTodaysIncomingGoods(invoices, today)).toBe(30000);
    expect(sumTodaysSupplierPaid(invoices, today)).toBe(22000);
    expect(sumRemainingSupplierDebt(invoices)).toBe(12000);
  });

  it('supports all 5 Arabic expense categories and calculates daily expense totals', () => {
    expect(EXPENSE_CATEGORIES).toEqual(['خبز', 'حليب', 'نقل', 'كهرباء', 'متفرقات']);

    const today = new Date(2026, 6, 10, 14, 0, 0);
    const yesterday = new Date(2026, 6, 9, 14, 0, 0);
    const expenses = [
      { category: 'خبز', amount: 1500, createdAt: today },
      { category: 'حليب', amount: 2200, createdAt: today },
      { category: 'كهرباء', amount: 4000, createdAt: yesterday },
    ];

    expect(sumTodaysExpenses(expenses, today)).toBe(3700);
  });

  it('calculates shift closing net balance from cash, credit payments, supplier paid, and expenses', () => {
    const summary = computeShiftNetSummary({
      cashInDrawer: 45000,
      todaysCreditPayments: 8000,
      todaysSupplierPaid: 12000,
      todaysExpenses: 3500,
    });

    expect(summary.totalOutflows).toBe(15500);
    expect(summary.netShiftBalance).toBe(37500);
  });

  it('formats Arabic notification and dispatches to both Telegram and OneSignal without blocking on failure', async () => {
    const formatted = formatOperationNotification({
      operationLabel: 'فاتورة مورد جديدة',
      storeName: APP_CONFIG.APP_NAME,
      staffName: 'أحمد',
      amount: 15000,
      details: 'موزع الحليب',
      timestamp: new Date(2026, 6, 10, 9, 30, 0),
    });

    expect(formatted.title).toBe('🔔 فاتورة مورد جديدة - سوبيرات فؤاد الواعر');
    expect(formatted.body).toContain('👤 العامل: أحمد');
    expect(formatted.body).toContain('دج');
    expect(formatted.body).toContain('📝 التفاصيل: موزع الحليب');

    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const res = await notifyOperation(
      {
        operationLabel: 'مصروف يومي جديد',
        staffName: 'أحمد',
        amount: 1200,
        details: 'خبز',
      },
      {
        settingsOverride: {
          telegramBotToken: 'test-token',
          telegramChatId: '12345',
          oneSignalAppId: 'app-id-1',
          oneSignalRestKey: 'rest-key-1',
        },
        fetchImpl: mockFetch,
      }
    );

    expect(res.dispatched).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain('https://api.telegram.org/bot');
    expect(mockFetch.mock.calls[1][0]).toBe('https://api.onesignal.com/notifications');

    // Non-blocking error handling when fetch fails
    const failingFetch = vi.fn().mockRejectedValue(new Error('Network down'));
    const failRes = await notifyOperation(
      { operationLabel: 'كريدي جديد', staffName: 'أحمد', amount: 500, details: 'زبون' },
      {
        settingsOverride: { telegramBotToken: 't', telegramChatId: 'c' },
        fetchImpl: failingFetch,
      }
    );
    expect(failRes.dispatched).toBe(true);
  });

  it('sends non-blocking JSON payload to Google Sheets webhook and never throws on network error', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const res = await sendToGoogleSheetsBackup(
      {
        type: 'EXPENSE',
        date: '2026-07-10T10:00:00Z',
        staffName: 'أحمد',
        title: 'خبز',
        amount: 1500,
        remaining: 0,
        note: 'خبز الصباح',
      },
      {
        webhookUrlOverride: 'https://script.google.com/macros/s/example/exec',
        fetchImpl: mockFetch,
      }
    );

    expect(res.sent).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body).toMatchObject({
      type: 'EXPENSE',
      staffName: 'أحمد',
      title: 'خبز',
      amount: 1500,
      remaining: 0,
      note: 'خبز الصباح',
    });

    const failingFetch = vi.fn().mockRejectedValue(new Error('Offline'));
    const failRes = await sendToGoogleSheetsBackup(
      { type: 'EXPENSE', amount: 500 },
      {
        webhookUrlOverride: 'https://script.google.com/macros/s/example/exec',
        fetchImpl: failingFetch,
      }
    );
    expect(failRes.sent).toBe(false);
  });

  it('estimates Base64 receipt payload size accurately', () => {
    const sample = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
    expect(estimateDataUrlBytes(sample)).toBe(3000);
  });

  it('uses Key for os_v2_ OneSignal keys, Basic for legacy keys, trims inputs, and parses 200 no-subscribers & 401 errors', async () => {
    const { buildOneSignalAuthHeader, sendOneSignalPush } = await import('../services/notifier');

    expect(buildOneSignalAuthHeader('  os_v2_app_abc123  ')).toBe('Key os_v2_app_abc123');
    expect(buildOneSignalAuthHeader('  legacy_rest_key_xyz  ')).toBe('Basic legacy_rest_key_xyz');

    // 200 with "All included players are not subscribed" -> ok: true, noSubscribedPlayers: true
    const noSubsFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: '', errors: ['All included players are not subscribed'] }),
    });
    const noSubsRes = await sendOneSignalPush({
      appId: '  app-uuid-1  ',
      restKey: '  os_v2_app_key1  ',
      title: 'اختبار',
      body: 'تجربة',
      fetchImpl: noSubsFetch,
    });
    expect(noSubsFetch).toHaveBeenCalledWith(
      'https://api.onesignal.com/notifications',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Key os_v2_app_key1',
        }),
      })
    );
    expect(JSON.parse(noSubsFetch.mock.calls[0][1].body).app_id).toBe('app-uuid-1');
    expect(noSubsRes.ok).toBe(true);
    expect(noSubsRes.noSubscribedPlayers).toBe(true);

    // 401 real error -> ok: false, status: 401, actual OneSignal error message preserved
    const authErrFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ errors: ['Access denied. Please include an Authorization header.'] }),
    });
    const errRes = await sendOneSignalPush({
      appId: 'app-uuid-1',
      restKey: 'bad_legacy_key',
      title: 'اختبار',
      body: 'تجربة',
      fetchImpl: authErrFetch,
    });
    expect(authErrFetch.mock.calls[0][1].headers.Authorization).toBe('Basic bad_legacy_key');
    expect(errRes.ok).toBe(false);
    expect(errRes.status).toBe(401);
    expect(errRes.errorMessage).toContain('Access denied');
  });
});
