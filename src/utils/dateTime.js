const ALGERIA_TIMEZONE = 'Africa/Algiers';

/**
 * Safely converts Firestore Timestamp (.toDate() or { seconds }),
 * JS Date, ISO string, or epoch number (ms or s) into a valid Date.
 */
export function toDateSafe(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      const dt = value.toDate();
      return dt instanceof Date && !Number.isNaN(dt.getTime()) ? dt : null;
    }
    if (typeof value.seconds === 'number' && Number.isFinite(value.seconds)) {
      const ms = value.seconds * 1000 + Math.floor((Number(value.nanoseconds) || 0) / 1e6);
      const dt = new Date(ms);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Support both Unix seconds (< 1e12) and milliseconds
    const ms = Math.abs(value) < 1e12 ? value * 1000 : value;
    const dt = new Date(ms);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats any supported timestamp into Algeria local time (24h):
 * `DD/MM/YYYY • HH:mm`
 */
export function formatOperationDateTime(value) {
  const dt = toDateSafe(value);
  if (!dt) return '';

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: ALGERIA_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(dt);
    const lookup = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        lookup[part.type] = part.value;
      }
    }
    const hour = lookup.hour === '24' ? '00' : lookup.hour || '00';
    return `${lookup.day}/${lookup.month}/${lookup.year} • ${hour}:${lookup.minute}`;
  } catch {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()} • ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }
}
