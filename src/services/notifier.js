import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  APP_CONFIG,
  ONESIGNAL_APP_ID,
  ONESIGNAL_REST_API_KEY,
  formatAmount,
} from '../config/appConfig';
import { hydrateIntegrationsConfig } from './integrationsConfig';

const ONESIGNAL_NOTIFICATIONS_URL = 'https://api.onesignal.com/notifications';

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
 * Reads Owner's Telegram settings from centralized `settings/integrations`
 * (cached locally in `@capacitor/preferences` / `localStorage`, with legacy fallback).
 * OneSignal always uses the permanently embedded credentials so push notifications
 * remain active on every fresh install and after clearing app data.
 */
async function loadNotificationSettings() {
  try {
    return (await hydrateIntegrationsConfig()) || {};
  } catch {
    return {};
  }
}

/**
 * Channel 1: Telegram Bot API dispatch.
 */
async function sendTelegramMessage({ botToken, chatId, text, fetchImpl = fetch }) {
  if (!botToken || !chatId || !fetchImpl) return { channel: 'telegram', skipped: true };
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

function buildOneSignalResult({ ok, status, parsedBody, rawText }) {
  const detailText = extractOneSignalErrorText(parsedBody, rawText);
  const normalizedDetail = detailText.toLowerCase();
  const noSubscribedPlayers =
    ok &&
    (normalizedDetail.includes('all included players are not subscribed') ||
      normalizedDetail.includes('no subscribed players'));

  return {
    channel: 'onesignal',
    ok: Boolean(ok),
    status,
    noSubscribedPlayers,
    errorMessage: ok ? '' : detailText || `HTTP ${status}`,
    rawMessage: detailText,
  };
}

/**
 * Channel 2: OneSignal REST API push notification dispatch.
 * Uses CapacitorHttp.post on native Android to bypass WebView CORS restrictions
 * ("Failed to fetch"), with standard fetch fallback on web browsers.
 */
export async function sendOneSignalPush({
  appId = ONESIGNAL_APP_ID,
  restKey = ONESIGNAL_REST_API_KEY,
  title,
  body,
  fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
  capacitorHttpImpl = CapacitorHttp,
  isNativeOverride = null,
}) {
  const cleanAppId = String(appId || '').trim() || ONESIGNAL_APP_ID;
  const cleanKey = String(restKey || '').trim() || ONESIGNAL_REST_API_KEY;
  if (!cleanAppId || !cleanKey) return { channel: 'onesignal', skipped: true };

  const headers = {
    'Content-Type': 'application/json',
    Authorization: buildOneSignalAuthHeader(cleanKey),
  };
  const payload = {
    app_id: cleanAppId,
    included_segments: ['Total Subscriptions'],
    headings: { ar: title, en: title },
    contents: { ar: body, en: body },
  };

  const isNative =
    isNativeOverride !== null ? Boolean(isNativeOverride) : Capacitor.isNativePlatform();

  try {
    if (isNative && capacitorHttpImpl && typeof capacitorHttpImpl.post === 'function') {
      const response = await capacitorHttpImpl.post({
        url: ONESIGNAL_NOTIFICATIONS_URL,
        headers,
        data: payload,
      });

      const status = Number(response?.status || 0);
      const ok = status >= 200 && status < 300;
      let parsedBody = null;
      let rawText = '';

      if (response?.data && typeof response.data === 'object') {
        parsedBody = response.data;
        rawText = JSON.stringify(response.data);
      } else if (typeof response?.data === 'string') {
        rawText = response.data;
        try {
          parsedBody = rawText ? JSON.parse(rawText) : null;
        } catch {
          // Keep rawText if body is not valid JSON
        }
      }

      return buildOneSignalResult({ ok, status, parsedBody, rawText });
    }

    if (!fetchImpl) {
      return {
        channel: 'onesignal',
        ok: false,
        status: 0,
        noSubscribedPlayers: false,
        errorMessage: 'عميل الشبكة غير متاح.',
      };
    }

    const response = await fetchImpl(ONESIGNAL_NOTIFICATIONS_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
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

    return buildOneSignalResult({
      ok: Boolean(response.ok),
      status: response.status,
      parsedBody,
      rawText,
    });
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
 * Non-blocking Dual Instant Notification Engine (Telegram + Permanent OneSignal).
 * Never throws so a failed notification never blocks saving data to Firestore.
 */
export async function notifyOperation(
  { operationLabel, storeName, staffName, amount, details, timestamp },
  {
    settingsOverride = null,
    fetchImpl = typeof fetch !== 'undefined' ? fetch : null,
    capacitorHttpImpl = CapacitorHttp,
    isNativeOverride = null,
  } = {}
) {
  try {
    const isNative =
      isNativeOverride !== null ? Boolean(isNativeOverride) : Capacitor.isNativePlatform();
    if (!fetchImpl && !isNative) return { dispatched: false, results: [] };

    const settings = settingsOverride || (await loadNotificationSettings()) || {};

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
      sendOneSignalPush({
        appId: settings.oneSignalAppId || ONESIGNAL_APP_ID,
        restKey: settings.oneSignalRestKey || ONESIGNAL_REST_API_KEY,
        title: formatted.title,
        body: formatted.body,
        fetchImpl,
        capacitorHttpImpl,
        isNativeOverride: isNative,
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
