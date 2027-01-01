import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { COLLECTIONS, ROLES } from '../config/appConfig';

const mockSetDoc = vi.fn();

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: true,
  db: { __mockDb: true },
  auth: { __mockAuth: true },
  app: null,
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ __collection: col, id }),
  setDoc: (...args) => mockSetDoc(...args),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  onSnapshot: (_ref, onNext) => {
    onNext({ exists: () => false, data: () => ({}) });
    return () => {};
  },
}));

const mockUsers = [];

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => ({
    items: collectionName === COLLECTIONS.USERS ? mockUsers : [],
    loading: false,
    error: '',
    retry: vi.fn(),
  }),
}));

import { StaffAccessCard } from '../features/dashboard/StaffAccessCard';
import { StaffWaitingScreen } from '../components/auth/StaffWaitingScreen';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Owner Staff Approval Gate & Control Panel ("إدارة دخول العمال")', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsers.length = 0;
    mockSetDoc.mockResolvedValue(undefined);
  });

  it('renders StaffWaitingScreen with Arabic waiting text and logout button', () => {
    render(
      <Providers>
        <StaffWaitingScreen />
      </Providers>
    );

    expect(screen.getByRole('heading', { name: 'في انتظار موافقة المالك للدخول...' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تسجيل الخروج' })).toBeInTheDocument();
  });

  it('hides StaffAccessCard completely for non-owner roles', () => {
    mockUsers.push({
      id: 'staff-1',
      name: 'العامل 1',
      role: ROLES.STAFF,
      approvalStatus: 'pending',
      pendingSessionId: 'sess-111',
    });

    render(
      <Providers>
        <StaffAccessCard isOwner={false} />
      </Providers>
    );

    expect(screen.queryByLabelText('إدارة دخول العمال')).not.toBeInTheDocument();
  });

  it('lets Owner approve pending staff, reject pending staff, and revoke active staff with ConfirmModal', async () => {
    mockUsers.push(
      {
        id: 'staff-1',
        name: 'العامل 1',
        role: ROLES.STAFF,
        approvalStatus: 'pending',
        pendingSessionId: 'sess-pending-1',
      },
      {
        id: 'staff-2',
        name: 'العامل 2',
        role: ROLES.STAFF,
        approvalStatus: 'approved',
        approvedSessionId: 'sess-active-2',
      }
    );

    render(
      <Providers>
        <StaffAccessCard isOwner />
      </Providers>
    );

    expect(screen.getByText('العامل 1')).toBeInTheDocument();
    expect(screen.getByText('العامل 2')).toBeInTheDocument();

    // 1. Approve Staff 1
    fireEvent.click(screen.getByRole('button', { name: 'قبول ✅' }));
    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ __collection: COLLECTIONS.USERS, id: 'staff-1' }),
        expect.objectContaining({
          approvedSessionId: 'sess-pending-1',
          approvalStatus: 'approved',
          pendingSessionId: '',
        }),
        { merge: true }
      );
    });

    // 2. Reject Staff 1
    fireEvent.click(screen.getByRole('button', { name: 'رفض ❌' }));
    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ __collection: COLLECTIONS.USERS, id: 'staff-1' }),
        expect.objectContaining({
          approvalStatus: 'rejected',
          pendingSessionId: '',
        }),
        { merge: true }
      );
    });

    // 3. Kick / Revoke active Staff 2 -> requires ConfirmModal confirmation
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء الدخول / طرد' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }));

    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ __collection: COLLECTIONS.USERS, id: 'staff-2' }),
        expect.objectContaining({
          approvedSessionId: '',
          approvalStatus: 'revoked',
        }),
        { merge: true }
      );
    });
  });
});
