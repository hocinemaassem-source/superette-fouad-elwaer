import { useMemo, useState } from 'react';
import { ShieldAlert, UserCheck, UserX, Users } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import { COLLECTIONS, ROLES } from '../../config/appConfig';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useToast } from '../../components/ui/ToastContext';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { CardSkeleton } from '../../components/ui/LoadingSkeleton';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { triggerLightHaptic } from '../../services/nativeBridge';

/**
 * Owner-only real-time Staff Login Approval & Active Session Control Panel ("إدارة دخول العمال").
 * Allows Owner to approve/reject pending login requests and immediately kick active staff.
 */
export function StaffAccessCard({ isOwner = false }) {
  const { showToast } = useToast();
  const usersQuery = useFirestoreCollection(COLLECTIONS.USERS, {
    maxItems: 50,
    orderField: 'createdAt',
    enabled: isOwner,
  });

  const [busyUid, setBusyUid] = useState('');
  const [revokeTarget, setRevokeTarget] = useState(null);

  const staffAccounts = useMemo(
    () => usersQuery.items.filter((u) => u.role === ROLES.STAFF),
    [usersQuery.items]
  );

  if (!isOwner) return null;

  const handleApprove = async (staff) => {
    if (!isFirebaseConfigured || !db || !staff?.pendingSessionId) return;
    setBusyUid(staff.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.USERS, staff.id),
        {
          approvedSessionId: staff.pendingSessionId,
          approvalStatus: 'approved',
          pendingSessionId: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await triggerLightHaptic();
      showToast({ message: `تم قبول دخول «${staff.name || 'العامل'}» بنجاح.`, type: 'success' });
    } catch {
      showToast({ message: 'تعذّر قبول طلب الدخول.', type: 'error' });
    } finally {
      setBusyUid('');
    }
  };

  const handleReject = async (staff) => {
    if (!isFirebaseConfigured || !db) return;
    setBusyUid(staff.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.USERS, staff.id),
        {
          approvalStatus: 'rejected',
          pendingSessionId: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await triggerLightHaptic();
      showToast({ message: `تم رفض طلب دخول «${staff.name || 'العامل'}».`, type: 'success' });
    } catch {
      showToast({ message: 'تعذّر رفض طلب الدخول.', type: 'error' });
    } finally {
      setBusyUid('');
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || !isFirebaseConfigured || !db) return;
    const target = revokeTarget;
    setBusyUid(target.id);
    try {
      await setDoc(
        doc(db, COLLECTIONS.USERS, target.id),
        {
          approvedSessionId: '',
          pendingSessionId: '',
          approvalStatus: 'revoked',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await triggerLightHaptic();
      setRevokeTarget(null);
      showToast({
        message: `تم إلغاء دخول وطرد «${target.name || 'العامل'}» فوراً.`,
        type: 'success',
      });
    } catch {
      setRevokeTarget(null);
      showToast({ message: 'تعذّر إلغاء دخول العامل.', type: 'error' });
    } finally {
      setBusyUid('');
    }
  };

  const pendingCount = staffAccounts.filter(
    (s) => s.approvalStatus === 'pending' && s.pendingSessionId
  ).length;

  return (
    <section
      aria-label="إدارة دخول العمال"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
              إدارة دخول العمال
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              قبول أو رفض طلبات الدخول وإلغاء الجلسات النشطة فوراً.
            </p>
          </div>
        </div>

        {pendingCount > 0 && (
          <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
            {pendingCount} بانتظار الموافقة
          </span>
        )}
      </div>

      {usersQuery.loading && staffAccounts.length === 0 ? (
        <CardSkeleton count={2} />
      ) : usersQuery.error ? (
        <ErrorBanner message={usersQuery.error} onRetry={usersQuery.retry} />
      ) : staffAccounts.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
          لا توجد حسابات عمال مسجّلة حالياً.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {staffAccounts.map((staff) => {
            const isPending = staff.approvalStatus === 'pending' && Boolean(staff.pendingSessionId);
            const isApproved =
              staff.approvalStatus === 'approved' && Boolean(staff.approvedSessionId);
            const isBusy = busyUid === staff.id;

            return (
              <li
                key={staff.id}
                className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-extrabold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {staff.name || staff.email || 'عامل'}
                    </p>
                    {staff.email && (
                      <p dir="ltr" className="text-[11px] text-slate-500 dark:text-slate-400 truncate text-end">
                        {staff.email}
                      </p>
                    )}
                  </div>

                  <span
                    className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full shrink-0 ${
                      isPending
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : isApproved
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {isPending
                      ? 'طلب دخول معلّق'
                      : isApproved
                        ? 'متصل ومصرّح له'
                        : staff.approvalStatus === 'rejected'
                          ? 'تم الرفض'
                          : staff.approvalStatus === 'revoked'
                            ? 'تم إلغاء الدخول'
                            : 'غير متصل'}
                  </span>
                </div>

                {isPending && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleApprove(staff)}
                      className="min-h-[48px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{isBusy ? 'جاري الحفظ...' : 'قبول ✅'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReject(staff)}
                      className="min-h-[48px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <UserX className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>رفض ❌</span>
                    </button>
                  </div>
                )}

                {isApproved && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setRevokeTarget(staff)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 disabled:opacity-60 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>إلغاء الدخول / طرد</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title="تأكيد إلغاء دخول العامل"
        message={`هل أنت متأكد من إلغاء صلاحية دخول «${revokeTarget?.name || 'العامل'}» وطرده من الجلسة الحالية فوراً؟`}
        confirmLabel="تأكيد"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={Boolean(busyUid)}
        onConfirm={handleConfirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </section>
  );
}
