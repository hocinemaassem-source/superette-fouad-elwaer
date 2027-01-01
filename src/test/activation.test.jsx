import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockGetDoc = vi.fn();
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
  getDoc: (...args) => mockGetDoc(...args),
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

describe('Reusable Activation Code & Remote Revocation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    snapshotCallback = null;
  });

  it('normalizes codes (trim + uppercase) and generates a persistent web device UUID', async () => {
    expect(normalizeActivationCode('  fouad-1  ')).toBe('FOUAD-1');

    const id1 = await getPersistentDeviceId();
    const id2 = await getPersistentDeviceId();
    expect(id1.length).toBeGreaterThanOrEqual(6);
    expect(id1).toBe(id2);
  });

  it('allows any active code to unlock on multiple phones without blocking on usedByDeviceId', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ active: true, usedByDeviceId: 'device-phone-A', label: 'سوبيرات فؤاد' }),
    });

    const resA = await activateDeviceWithCode('  fouad-1  ', {
      deviceIdOverride: 'device-phone-A',
    });
    const resB = await activateDeviceWithCode('FOUAD-1', {
      deviceIdOverride: 'device-phone-B',
    });

    expect(resA).toMatchObject({ code: 'FOUAD-1', deviceId: 'device-phone-A', reusable: true });
    expect(resB).toMatchObject({ code: 'FOUAD-1', deviceId: 'device-phone-B', reusable: true });
  });

  it('rejects inactive or missing codes', async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ active: false }),
    });
    await expect(
      activateDeviceWithCode('FOUAD-REVOKED', { deviceIdOverride: 'device-phone-A' })
    ).rejects.toThrow(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);

    mockGetDoc.mockResolvedValueOnce({
      exists: () => false,
      data: () => ({}),
    });
    await expect(
      activateDeviceWithCode('UNKNOWN-1', { deviceIdOverride: 'device-phone-A' })
    ).rejects.toThrow(ACTIVATION_ERRORS.INVALID_OR_INACTIVE);
  });

  it('triggers remote revocation via onSnapshot when active becomes false', () => {
    const onValid = vi.fn();
    const onRevoked = vi.fn();

    subscribeToActivationStatus({
      code: 'FOUAD-1',
      deviceId: 'device-phone-B',
      onValid,
      onRevoked,
    });

    // Active code remains valid even if usedByDeviceId holds another device
    snapshotCallback({
      exists: () => true,
      data: () => ({ active: true, usedByDeviceId: 'device-phone-A', label: '3 مستخدمين' }),
    });
    expect(onValid).toHaveBeenCalledTimes(1);
    expect(onRevoked).not.toHaveBeenCalled();

    // Developer sets active: false -> immediately revoked
    snapshotCallback({
      exists: () => true,
      data: () => ({ active: false, usedByDeviceId: 'device-phone-A' }),
    });
    expect(onRevoked).toHaveBeenCalledWith(ACTIVATION_ERRORS.REVOKED);
  });

  it('renders ActivationScreen RTL Arabic UI with 3-user badge and empty validation', async () => {
    render(
      <Providers>
        <ActivationScreen />
      </Providers>
    );

    expect(screen.getByText('نسخة مرخّصة • 3 مستخدمين')).toBeInTheDocument();
    const input = screen.getByLabelText('كود التفعيل');
    expect(input).toHaveAttribute('dir', 'ltr');

    fireEvent.click(screen.getByRole('button', { name: 'تفعيل الآن' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('يرجى إدخال كود التفعيل أولاً.');
  });

  it('keeps activation_codes list denied in firestore.rules', () => {
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /activation_codes/{code}');
    expect(rules).toContain('allow list: if false;');
  });
});
