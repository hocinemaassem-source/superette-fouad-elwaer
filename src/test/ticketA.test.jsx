import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { formatOperationDateTime, toDateSafe } from '../utils/dateTime';
import { OperationDateTime } from '../components/ui/LtrValue';
import { buildWhatsAppReminderUrl } from '../features/credits/creditUtils';
import { mapAuthErrorToArabic } from '../context/AuthContext';
import { CREDIT_TX_TYPES } from '../config/appConfig';

describe('Ticket A — Unified Algeria Date/Time, Safe-Area & Accurate Auth Errors', () => {
  it('formats Firestore Timestamp, ISO string, and epoch numbers into Algeria 24h DD/MM/YYYY • HH:mm', () => {
    // 2027-01-01T13:45:00Z -> Africa/Algiers (UTC+1) is 01/01/2027 • 14:45
    const iso = '2027-01-01T13:45:00.000Z';
    const epochMs = Date.parse(iso);
    const epochSec = Math.floor(epochMs / 1000);
    const firestoreTs = { toDate: () => new Date(epochMs) };
    const plainTs = { seconds: epochSec, nanoseconds: 0 };

    expect(formatOperationDateTime(iso)).toBe('01/01/2027 • 14:45');
    expect(formatOperationDateTime(epochMs)).toBe('01/01/2027 • 14:45');
    expect(formatOperationDateTime(epochSec)).toBe('01/01/2027 • 14:45');
    expect(formatOperationDateTime(firestoreTs)).toBe('01/01/2027 • 14:45');
    expect(formatOperationDateTime(plainTs)).toBe('01/01/2027 • 14:45');
    expect(toDateSafe(null)).toBeNull();
    expect(formatOperationDateTime('')).toBe('');
  });

  it('renders OperationDateTime wrapped in dir="ltr" and unicode-bidi: isolate', () => {
    render(<OperationDateTime value="2027-01-01T13:45:00.000Z" />);
    const el = screen.getByText('01/01/2027 • 14:45');
    expect(el).toHaveAttribute('dir', 'ltr');
    expect(el.style.unicodeBidi).toBe('isolate');
  });

  it('includes DD/MM/YYYY • HH:mm formatted lines inside WhatsApp statement URL when transactions are passed', () => {
    const url = buildWhatsAppReminderUrl({
      phone: '0551234567',
      fullName: 'يوسف',
      currentBalance: 2500,
      transactions: [
        {
          id: 'tx1',
          type: CREDIT_TX_TYPES.DEBT,
          amount: 2500,
          createdAt: '2027-01-01T13:45:00.000Z',
        },
      ],
    });
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('01/01/2027 • 14:45');
    expect(decoded).toContain('دين');
  });

  it('maps exact Firebase Auth error codes in Arabic and appends raw (error.code) for unexpected errors', () => {
    expect(mapAuthErrorToArabic({ code: 'auth/invalid-credential' })).toContain('غير صحيحة');
    expect(mapAuthErrorToArabic({ code: 'auth/user-not-found' })).toContain('لا يوجد حساب');
    expect(mapAuthErrorToArabic({ code: 'auth/wrong-password' })).toContain('كلمة المرور');
    expect(mapAuthErrorToArabic({ code: 'auth/too-many-requests' })).toContain('المحاولات');
    expect(mapAuthErrorToArabic({ code: 'permission-denied' })).toContain('صلاحية');
    expect(mapAuthErrorToArabic({ code: 'auth/network-request-failed' })).toContain('الإنترنت');

    const unexpected = mapAuthErrorToArabic({
      code: 'auth/internal-error',
      message: 'Internal failure',
    });
    expect(unexpected).toContain('(auth/internal-error)');
  });

  it('enforces Android safe-area CSS, viewport-fit=cover, and Capacitor-compatible Firebase Auth persistence', () => {
    const root = process.cwd();
    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(indexHtml).toContain('viewport-fit=cover');

    const indexCss = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
    expect(indexCss).toContain('env(safe-area-inset-top');
    expect(indexCss).toContain('.pt-safe-screen');

    const fbConfig = fs.readFileSync(path.join(root, 'src/firebase/config.js'), 'utf8');
    expect(fbConfig).toContain('indexedDBLocalPersistence');
    expect(fbConfig).toContain('browserLocalPersistence');
  });
});
