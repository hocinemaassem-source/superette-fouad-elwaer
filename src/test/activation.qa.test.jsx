import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

const mockSignOut = vi.fn();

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
  setDoc: vi.fn().mockResolvedValue(undefined),
  writeBatch: vi.fn(),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  onSnapshot: (_ref, onNext) => {
    onNext({ exists: () => false, data: () => ({}) });
    return () => {};
  },
}));

import App from '../App';

describe('Activation Gate Bypass QA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockSignOut.mockResolvedValue(undefined);
  });

  it('bypasses ActivationScreen and opens directly to LoginScreen on any fresh device install', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /تفعيل التطبيق/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('كود التفعيل')).not.toBeInTheDocument();
    expect(mockSignOut).not.toHaveBeenCalled();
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
