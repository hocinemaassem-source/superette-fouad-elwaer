import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockGetDoc = vi.fn();
const mockSignOut = vi.fn();
let activeSnapshotHandler = null;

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
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: vi.fn().mockResolvedValue(undefined),
  writeBatch: vi.fn(),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  onSnapshot: (ref, onNext) => {
    if (ref?.__collection === 'activation_codes') {
      activeSnapshotHandler = onNext;
      onNext({
        exists: () => true,
        data: () => ({
          active: true,
          usedByDeviceId: 'any-other-phone',
          label: 'نسخة مرخّصة',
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
import { ACTIVATION_ERRORS } from '../services/deviceLock';

describe('Activation Gate End-to-End & Remote Revocation QA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    activeSnapshotHandler = null;
    mockSignOut.mockResolvedValue(undefined);
  });

  it('blocks unactivated device on ActivationScreen, unlocks on reusable active code, and immediately locks out on active: false', async () => {
    mockGetDoc.mockImplementation(async (ref) => {
      if (ref?.__collection === 'activation_codes') {
        return {
          exists: () => true,
          data: () => ({ active: true, usedByDeviceId: 'phone-1', label: 'سوبيرات فؤاد' }),
        };
      }
      return { exists: () => false, data: () => ({}) };
    });

    render(<App />);

    // 1. Unactivated device is blocked on "تفعيل التطبيق 🔑"
    expect(await screen.findByRole('heading', { name: /تفعيل التطبيق/ })).toBeInTheDocument();
    expect(screen.getByText('نسخة مرخّصة • 3 مستخدمين')).toBeInTheDocument();

    // 2. Enter valid reusable code -> unlocks and shows LoginScreen
    fireEvent.change(screen.getByLabelText('كود التفعيل'), {
      target: { value: 'FOUAD-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تفعيل الآن' }));

    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();

    // 3. Remote revocation (developer sets active: false) -> immediate lockout + signOut
    await act(async () => {
      activeSnapshotHandler({
        exists: () => true,
        data: () => ({ active: false }),
      });
    });

    expect(await screen.findByRole('heading', { name: /تفعيل التطبيق/ })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(ACTIVATION_ERRORS.REVOKED);
    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
    });
  });

  it('confirms firestore.rules & build-apk.yml invariants remain intact', () => {
    const root = process.cwd();
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /activation_codes/{code}');
    expect(rules).toContain('allow list: if false;');

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain("node-version: '20'");
    expect(workflow).toContain("java-version: '17'");
    expect(workflow).toContain('npx cap sync android');
  });
});
