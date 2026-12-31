import { doc, getDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import { COLLECTIONS, SETTINGS_DOCS } from '../config/appConfig';

async function loadBackupWebhookUrl() {
  if (!isFirebaseConfigured || !db) return '';
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BACKUP));
    if (!snap.exists()) return '';
    const url = snap.data()?.googleSheetsWebhookUrl;
    return typeof url === 'string' && url.startsWith('https://') ? url.trim() : '';
  } catch {
    return '';
  }
}

/**
 * Sends a non-blocking JSON backup payload to the Owner's Google Apps Script Web App URL.
 * Never throws or blocks Firestore writes.
 */
export async function sendToGoogleSheetsBackup(
  { type, date = new Date().toISOString(), staffName = '', title = '', amount = 0, remaining = 0, note = '' },
  { webhookUrlOverride = null, fetchImpl = typeof fetch !== 'undefined' ? fetch : null } = {}
) {
  try {
    if (!fetchImpl) return { sent: false };

    const webhookUrl =
      webhookUrlOverride !== null ? webhookUrlOverride : await loadBackupWebhookUrl();

    if (!webhookUrl || !webhookUrl.startsWith('https://')) {
      return { sent: false, skipped: true };
    }

    const payload = {
      type,
      date,
      staffName,
      title,
      amount: Number(amount) || 0,
      remaining: Number(remaining) || 0,
      note: String(note || ''),
    };

    // text/plain avoids CORS preflight issues with Google Apps Script Web Apps
    const response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });

    return { sent: true, ok: response.ok, status: response.status };
  } catch {
    return { sent: false };
  }
}
