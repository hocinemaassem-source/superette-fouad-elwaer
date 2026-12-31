import { doc, getDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import {
  APP_CONFIG,
  COLLECTIONS,
  SETTINGS_DOCS,
  formatAmount,
} from '../config/appConfig';

/**
 * Formats the structured Arabic notification message required for Telegram & OneSignal.
 */
export function formatOperationNotification({
  operationLabel,
  storeName = APP_CONFIG.APP_NAME,
  staffName = 'المستخدم',
  amount = null,
  details = '',
  timestamp = new Date(),
}) {
  const timeStr = timestamp.toLocaleTimeString('ar-DZ', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const amountPart =
    amount !== null && amount !== undefined && Number.isFinite(Number(amount))
      ? `💰 المبلغ: ${formatAmount(amount)} ${APP_CONFIG.CURRENCY} | `
      : '';

  const line1 = `🔔 ${operationLabel} - ${storeName}`;
  const line2 = `👤 العامل: ${staffName} | ${amountPart}📝 التفاصيل: ${details || '—'} | 🕒 الوقت: ${timeStr}`;

  return {
    title: line1,
    body: line2,
    fullText: `${line1}\n${line2}`,
  };
}

/**
 * Reads Owner's notification settings from Firestore `settings/notifications`.
 * Never hardcodes tokens or keys.
 */
async function loadNotificationSettings() {
  if (!isFirebaseConfigured || !db) return null;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.NOTIFICATIONS));
    if (!snap.exists()) return null;
    return snap.data();
  } catch {
    return null;
  }
}

/**
 * Channel 1: Telegram Bot API dispatch.
 */
async function sendTelegramMessage({ botToken, chatId, text, fetchImpl = fetch }) {
  if (!botToken || !chatId) return { channel: 'telegram', skipped: true };
  const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
    }),
  });
  return { channel: 'telegram', ok: response.ok, status: response.status };
}

/**
 * Channel 2: OneSignal REST API push notification dispatch.
 */
async function sendOneSignalPush({ appId, restKey, title, body, fetchImpl = fetch }) {
  if (!appId || !restKey) return { channel: 'onesignal', skipped: true };
  const response = await fetchImpl('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${restKey}`,
    },
    body: JSON.stringify({
      app_id: appId,
      included_segments: ['Total Subscriptions'],
      headings: { ar: title, en: title },
      contents: { ar: body, en: body },
    }),
  });
  return { channel: 'onesignal', ok: response.ok, status: response.status };
}

/**
 * Non-blocking Dual Instant Notification Engine (Telegram + OneSignal).
 * Never throws so a failed notification never blocks saving data to Firestore.
 */
export async function notifyOperation(
  { operationLabel, storeName, staffName, amount, details, timestamp },
  { settingsOverride = null, fetchImpl = typeof fetch !== 'undefined' ? fetch : null } = {}
) {
  try {
    if (!fetchImpl) return { dispatched: false, results: [] };

    const settings = settingsOverride || (await loadNotificationSettings());
    if (!settings) return { dispatched: false, results: [] };

    const formatted = formatOperationNotification({
      operationLabel,
      storeName,
      staffName,
      amount,
      details,
      timestamp,
    });

    const results = await Promise.allSettled([
      sendTelegramMessage({
        botToken: settings.telegramBotToken,
        chatId: settings.telegramChatId,
        text: formatted.fullText,
        fetchImpl,
      }),
      sendOneSignalPush({
        appId: settings.oneSignalAppId,
        restKey: settings.oneSignalRestKey,
        title: formatted.title,
        body: formatted.body,
        fetchImpl,
      }),
    ]);

    return {
      dispatched: true,
      message: formatted.fullText,
      results,
    };
  } catch {
    return { dispatched: false, results: [] };
  }
}
