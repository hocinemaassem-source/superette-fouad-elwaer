import { getLocalIsoDate, toDateSafe } from '../features/credits/creditUtils';

export const DATE_FILTER_OPTIONS = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'هذا الأسبوع' },
  { id: 'all', label: 'الكل' },
];

/**
 * Checks whether a timestamp/Date/ISO string falls inside the selected quick date range.
 * - 'all'   => always true
 * - 'today' => same local calendar day as referenceDate
 * - 'week'  => within the trailing 7 local calendar days (inclusive of today)
 */
export function matchesDateRange(value, range = 'all', referenceDate = new Date()) {
  if (!range || range === 'all') return true;
  const dt = toDateSafe(value);
  if (!dt) return false;

  if (range === 'today') {
    return getLocalIsoDate(dt) === getLocalIsoDate(referenceDate);
  }

  if (range === 'week') {
    const weekStart = new Date(referenceDate);
    weekStart.setDate(referenceDate.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);

    const endOfToday = new Date(referenceDate);
    endOfToday.setHours(23, 59, 59, 999);

    return dt >= weekStart && dt <= endOfToday;
  }

  return true;
}

/**
 * Builds Firestore-rules-compatible immutable attribution fields for new records.
 * Note: firestore.rules enforces strict `hasOnly(...)` keys with `createdBy` (UID)
 * and `createdByName` (display name), so keeping these exact keys requires zero
 * rules redeploy while still persisting both UID and staff name on every record.
 */
export function buildAttribution(profile) {
  return {
    createdBy: String(profile?.uid || '').trim(),
    createdByName: String(profile?.name || '').trim(),
  };
}

/**
 * Reads the persisted creator UID from either legacy/current (`createdBy`, `staffId`)
 * or explicit (`createdByUid`) field shapes.
 */
export function getRecordAuthorUid(record) {
  return String(record?.createdByUid || record?.createdBy || record?.staffId || '').trim();
}

/**
 * Reads the persisted creator display name from `createdByName` or `staffName`.
 */
export function getRecordAuthorName(record) {
  return String(record?.createdByName || record?.staffName || '').trim();
}
