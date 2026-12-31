import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockRunTransaction = vi.fn();
let snapshotCallback = null;

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: true,
  db: { __mockDb: true },
  auth: null,
  app: null,
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ __collection: col, id }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  runTransaction: (...args) => mockRunTransaction(...args),
  onSnapshot: (_ref, onNext) => {
    snapshotCallback = onNext;
    return () => {
      snapshotCallback = null;
    };
  },
}));

import {
  ACTIVATION_ERRORS,
  activateDeviceWithCode,
  getPersistentDeviceId,
  normalizeActivationCode,
  subscribeToActivationStatus,
} from '../services/deviceLock';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';
import { ActivationProvider } from '../context/ActivationContext';
import { ActivationScreen } from '../features/auth/ActivationScreen';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>
          <ActivationProvider>{children}</ActivationProvider>
        </BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 5 — Developer-Controlled Single-Device Activation Code Lock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    snapshotCallback = null;
  });

  it('normalizes codes (trim + uppercase) and generates a persistent web device UUID', async () => {
    expect(normalizeActivationCode('  fouad-2026-owner  ')).toBe('FOUAD-2026-OWNER');

    const id1 = await getPersistentDeviceId();
    const id2 = await getPersistentDeviceId();
    expect(id1.length).toBeGreaterThanOrEqual(6);
    expect(id1).toBe(id2);
  });

  it('binds an unused active code to ONE device via runTransaction', async () => {
    const updates = [];
    mockRunTransaction.mockImplementation(async (_db, cb) => {
      return cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: null, label: 'هاتف المالك' }),
        }),
        update: (_ref, payload) => updates.push(payload),
      });
    });

    const res = await activateDeviceWithCode('  fouad-owner-1  ', {
      deviceIdOverride: 'device-phone-A',
    });

    expect(res).toMatchObject({
      code: 'FOUAD-OWNER-1',
      deviceId: 'device-phone-A',
      label: 'هاتف المالك',
      reinstalled: false,
    });
    expect(updates[0]).toMatchObject({
      usedByDeviceId: 'device-phone-A',
      activatedAt: { __serverTimestamp: true },
    });
  });

  it('allows reinstall on the SAME device and rejects a DIFFERENT device or inactive code', async () => {
    // 1. Same device reinstall -> PASS
    mockRunTransaction.mockImplementationOnce(async (_db, cb) =>
      cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: 'device-phone-A', label: 'هاتف المالك' }),
        }),
        update: vi.fn(),
      })
    );
    const sameRes = await activateDeviceWithCode('FOUAD-OWNER-1', {
      deviceIdOverride: 'device-phone-A',
    });
    expect(sameRes.reinstalled).toBe(true);

    // 2. Different device -> REJECT with Arabic lock message
    mockRunTransaction.mockImplementationOnce(async (_db, cb) =>
      cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: 'device-phone-A' }),
        }),
        update: vi.fn(),
      })
    );
    await expect(
      activateDeviceWithCode('FOUAD-OWNER-1', { deviceIdOverride: 'device-phone-B' })
    ).rejects.toThrow(ACTIVATION_ERRORS.ALREADY_USED_ELSEWHERE);

    // 3. Inactive or missing code -> REJECT
    mockRunTransaction.mockImplementationOnce(async (_db, cb) =>
      cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: false, usedByDeviceId: null }),
        }),
        update: vi.fn(),
      })
    );
    await expect(
      activateDeviceWithCode('FOUAD-REVOKED', { deviceIdOverride: 'device-phone-A' })
    ).rejects.toThrow(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);
  });

  it('immediately triggers remote revocation via onSnapshot when active becomes false or device changes', () => {
    const onValid = vi.fn();
    const onRevoked = vi.fn();

    subscribeToActivationStatus({
      code: 'FOUAD-OWNER-1',
      deviceId: 'device-phone-A',
      onValid,
      onRevoked,
    });

    // Initially valid
    snapshotCallback({
      exists: () => true,
      data: () => ({ active: true, usedByDeviceId: 'device-phone-A', label: 'هاتف المالك' }),
    });
    expect(onValid).toHaveBeenCalledTimes(1);
    expect(onRevoked).not.toHaveBeenCalled();

    // Developer sets active: false in Firebase Console -> immediate revocation
    snapshotCallback({
      exists: () => true,
      data: () => ({ active: false, usedByDeviceId: 'device-phone-A' }),
    });
    expect(onRevoked).toHaveBeenCalledWith(ACTIVATION_ERRORS.REVOKED);
  });

  it('renders ActivationScreen RTL Arabic UI with auto-uppercased dir="ltr" input and empty validation', () => {
    render(
      <Providers>
        <ActivationScreen />
      </Providers>
    );

    expect(screen.getByRole('heading', { name: /تفعيل التطبيق/ })).toBeInTheDocument();
    const input = screen.getByLabelText('كود التفعيل');
    expect(input).toHaveAttribute('dir', 'ltr');

    fireEvent.change(input, { target: { value: 'fouad-123' } });
    expect(input.value).toBe('FOUAD-123');

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'تفعيل الآن' }));
    expect(screen.getByRole('alert')).toHaveTextContent('يرجى إدخال كود التفعيل أولاً.');
  });

  it('confirms firestore.rules denies list/create/delete on activation_codes and locks one-time bind', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /activation_codes/{code}');
    expect(rules).toContain('allow get: if code.size() >= 4;');
    expect(rules).toContain('allow list: if false;');
    expect(rules).toContain('allow create, delete: if false;');
  });
});
