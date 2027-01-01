import {
  APP_CONFIG,
  formatAmount,
} from '../config/appConfig';
import { hydrateIntegrationsConfig } from './integrationsConfig';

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
 * Reads Owner's notification settings from centralized `settings/integrations`
 * (cached locally in `@capacitor/preferences` / `localStorage`, with legacy fallback).
 * Never hardcodes tokens or keys.
 */
async function loadNotificationSettings() {
  try {
    return await hydrateIntegrationsConfig();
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
 * Builds the OneSignal Authorization header:
 * - Keys starting with "os_v2_" use `Key <apiKey>`
 * - Legacy keys use `Basic <apiKey>`
 */
export function buildOneSignalAuthHeader(apiKey) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) return '';
  return cleanKey.startsWith('os_v2_') ? `Key ${cleanKey}` : `Basic ${cleanKey}`;
}

/**
 * Extracts readable error text from a OneSignal HTTP response body.
 */
function extractOneSignalErrorText(parsedBody, rawText) {
  if (parsedBody && typeof parsedBody === 'object') {
    if (Array.isArray(parsedBody.errors) && parsedBody.errors.length > 0) {
      return parsedBody.errors
        .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
        .join(' | ');
    }
    if (parsedBody.errors && typeof parsedBody.errors === 'object') {
      return JSON.stringify(parsedBody.errors);
    }
    if (typeof parsedBody.message === 'string' && parsedBody.message.trim()) {
      return parsedBody.message.trim();
    }
  }
  return String(rawText || '').trim();
}

/**
 * Channel 2: OneSignal REST API push notification dispatch.
 */
export async function sendOneSignalPush({ appId, restKey, title, body, fetchImpl = fetch }) {
  const cleanAppId = String(appId || '').trim();
  const cleanKey = String(restKey || '').trim();
  if (!cleanAppId || !cleanKey) return { channel: 'onesignal', skipped: true };

  try {
    const response = await fetchImpl('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: buildOneSignalAuthHeader(cleanKey),
      },
      body: JSON.stringify({
        app_id: cleanAppId,
        included_segments: ['Total Subscriptions'],
        headings: { ar: title, en: title },
        contents: { ar: body, en: body },
      }),
    });

    let rawText = '';
    let parsedBody = null;
    try {
      if (typeof response.text === 'function') {
        rawText = await response.text();
        if (rawText) {
          parsedBody = JSON.parse(rawText);
        }
      } else if (typeof response.json === 'function') {
        parsedBody = await response.json();
      }
    } catch {
      // Keep rawText if body is not valid JSON
    }

    const detailText = extractOneSignalErrorText(parsedBody, rawText);
    const normalizedDetail = detailText.toLowerCase();
    const noSubscribedPlayers =
      response.ok &&
      (normalizedDetail.includes('all included players are not subscribed') ||
        normalizedDetail.includes('no subscribed players'));

    return {
      channel: 'onesignal',
      ok: Boolean(response.ok),
      status: response.status,
      noSubscribedPlayers,
      errorMessage: response.ok ? '' : detailText || `HTTP ${response.status}`,
      rawMessage: detailText,
    };
  } catch (err) {
    return {
      channel: 'onesignal',
      ok: false,
      status: 0,
      noSubscribedPlayers: false,
      errorMessage: err?.message || 'خطأ في الاتصال بالشبكة',
    };
  }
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
      settings.telegramEnabled === false
        ? Promise.resolve({ channel: 'telegram', skipped: true })
        : sendTelegramMessage({
            botToken: settings.telegramBotToken,
            chatId: settings.telegramChatId,
            text: formatted.fullText,
            fetchImpl,
          }),
      settings.oneSignalEnabled === false
        ? Promise.resolve({ channel: 'onesignal', skipped: true })
        : sendOneSignalPush({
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
