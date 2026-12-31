import { LocalNotifications } from '@capacitor/local-notifications';
import { APP_CONFIG, formatAmount } from '../config/appConfig';

const CREDIT_NOTIFICATION_TAG = 'credit_due_reminder';

/**
 * Detects whether native Capacitor LocalNotifications is available.
 */
function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Produces a deterministic positive 32-bit integer notification ID from a customer ID.
 */
export function getReminderNotificationId(customerId) {
  let hash = 0;
  const input = String(customerId || '');
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) % 900000;
  }
  return 100000 + Math.abs(hash);
}

/**
 * Builds the 09:00 AM local Date object for an ISO YYYY-MM-DD due date.
 */
export function buildNineAmScheduleDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 9, 0, 0, 0);
}

/**
 * Schedules local 09:00 AM due-date reminders on the Owner's Android phone.
 * Gracefully no-ops on web browsers without throwing.
 */
export async function syncOwnerDueDateReminders(customers = []) {
  if (!isNativePlatform()) {
    return { supported: false, scheduledCount: 0 };
  }

  try {
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') {
      permission = await LocalNotifications.requestPermissions();
    }
    if (permission.display !== 'granted') {
      return { supported: true, granted: false, scheduledCount: 0 };
    }

    const pending = await LocalNotifications.getPending();
    const existingCreditReminders = (pending.notifications || []).filter(
      (n) => n.extra?.tag === CREDIT_NOTIFICATION_TAG
    );

    if (existingCreditReminders.length > 0) {
      await LocalNotifications.cancel({
        notifications: existingCreditReminders.map((n) => ({ id: n.id })),
      });
    }

    const now = new Date();
    const notifications = [];

    for (const customer of customers) {
      const balance = Number(customer.currentBalance) || 0;
      if (balance <= 0 || !customer.nextDueDate) continue;

      const scheduleAt = buildNineAmScheduleDate(customer.nextDueDate);
      if (!scheduleAt || scheduleAt <= now) continue;

      const name = customer.fullName || customer.customerName || 'زبون';
      notifications.push({
        id: getReminderNotificationId(customer.id),
        title: `تذكير ${APP_CONFIG.APP_NAME}`,
        body: `موعد تسديد كريدي: ${name} - ${formatAmount(balance)} ${APP_CONFIG.CURRENCY}`,
        schedule: { at: scheduleAt, allowWhileIdle: true },
        extra: {
          tag: CREDIT_NOTIFICATION_TAG,
          customerId: customer.id,
        },
      });
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }

    return {
      supported: true,
      granted: true,
      scheduledCount: notifications.length,
    };
  } catch {
    return { supported: false, scheduledCount: 0 };
  }
}
