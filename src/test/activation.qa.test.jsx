import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockRunTransaction = vi.fn();
const mockSignOut = vi.fn();
let activeSnapshotHandler = null;
let boundDeviceIdInDb = null;

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: true,
  db: { __mockDb: true },
  auth: { __mockAuth: true },
  app: null,
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => {
    cb(null);
    return () => {};
  },
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
  signOut: (...args) => mockSignOut(...args),
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ __collection: col, id }),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  setDoc: vi.fn(),
  writeBatch: vi.fn(),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  runTransaction: (...args) => mockRunTransaction(...args),
  onSnapshot: (ref, onNext) => {
    if (ref?.__collection === 'activation_codes') {
      activeSnapshotHandler = onNext;
      onNext({
        exists: () => true,
        data: () => ({
          active: true,
          usedByDeviceId: boundDeviceIdInDb,
          label: 'هاتف المالك',
        }),
      });
    } else {
      onNext({ exists: () => false, data: () => ({}) });
    }
    return () => {
      if (ref?.__collection === 'activation_codes') {
        activeSnapshotHandler = null;
      }
    };
  },
}));

import App from '../App';
import { ACTIVATION_ERRORS, activateDeviceWithCode } from '../services/deviceLock';

describe('Ticket 5 Strict QA Verification — End-to-End Gate & Revocation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    activeSnapshotHandler = null;
    boundDeviceIdInDb = null;
    mockSignOut.mockResolvedValue(undefined);
  });

  it('blocks unactivated device on ActivationScreen, unlocks on valid code, and immediately locks out on active: false', async () => {
    mockRunTransaction.mockImplementation(async (_db, cb) =>
      cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: null, label: 'هاتف المالك' }),
        }),
        update: (_ref, payload) => {
          boundDeviceIdInDb = payload.usedByDeviceId;
        },
      })
    );

    render(<App />);

    // 1. Unactivated device is strictly blocked on "تفعيل التطبيق 🔑"
    expect(await screen.findByRole('heading', { name: /تفعيل التطبيق/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'تسجيل الدخول' })).not.toBeInTheDocument();

    // 2. Enter valid unused code -> unlocks and shows LoginScreen
    fireEvent.change(screen.getByLabelText('كود التفعيل'), {
      target: { value: 'FOUAD-2026-OWNER' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تفعيل الآن' }));

    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(mockRunTransaction).toHaveBeenCalledTimes(1);

    // 3. Remote revocation (developer sets active: false) -> immediate lockout + signOut
    await act(async () => {
      activeSnapshotHandler({
        exists: () => true,
        data: () => ({ active: false, usedByDeviceId: 'any-device' }),
      });
    });

    expect(await screen.findByRole('heading', { name: /تفعيل التطبيق/ })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(ACTIVATION_ERRORS.REVOKED);
    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
    });
  });

  it('strictly rejects a code already bound to a different deviceId', async () => {
    mockRunTransaction.mockImplementation(async (_db, cb) =>
      cb({
        get: async () => ({
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: 'android-owner-01' }),
        }),
        update: vi.fn(),
      })
    );

    await expect(
      activateDeviceWithCode('FOUAD-2026-OWNER', { deviceIdOverride: 'android-intruder-02' })
    ).rejects.toThrow(ACTIVATION_ERRORS.ALREADY_USED_ELSEWHERE);
  });

  it('confirms firestore.rules & build-apk.yml invariants remain intact', () => {
    const root = process.cwd();
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /activation_codes/{code}');
    expect(rules).toContain('allow list: if false;');
    expect(rules).toContain('allow create, delete: if false;');
    expect(rules).toContain("affectedKeys().hasOnly(['usedByDeviceId', 'activatedAt'])");
    expect(rules).toContain("resource.data.get('active', false) == true");
    expect(rules).toContain("request.resource.data.get('active', false) == true");

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain("node-version: '20'");
    expect(workflow).toContain("java-version: '17'");
    expect(workflow).toContain('npx cap sync android');
  });
});
