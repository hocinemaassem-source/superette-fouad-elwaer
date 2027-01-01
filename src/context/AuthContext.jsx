import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase/config';
import { COLLECTIONS, ROLES, SETTINGS_DOCS, STORAGE_KEYS } from '../config/appConfig';
import { getStoredValue, setStoredValue } from '../services/preferencesStorage';
import { logoutOneSignalUser, tagOneSignalUserRole } from '../services/oneSignalNative';

export const STAFF_ACCESS_DENIED_MESSAGE =
  'تم رفض الطلب أو إلغاء صلاحية الدخول من طرف المالك.';

function generateSessionUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess-${crypto.randomUUID()}`;
  }
  const rand = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `sess-${rand()}${rand()}-${rand()}-${rand()}-${Date.now()}`;
}

export async function getOrCreateLocalSessionId() {
  const existing = await getStoredValue(STORAGE_KEYS.SESSION_ID);
  if (existing && String(existing).trim().length >= 8) {
    return String(existing).trim();
  }
  const generated = generateSessionUuid();
  await setStoredValue(STORAGE_KEYS.SESSION_ID, generated);
  return generated;
}

const AuthContext = createContext({
  user: null,
  profile: null,
  loading: true,
  authError: '',
  approvalStatus: 'approved',
  sessionNotice: '',
  clearSessionNotice: () => {},
  canBootstrapOwner: false,
  checkingBootstrap: false,
  signIn: async () => {},
  setupFirstOwner: async () => {},
  signOutUser: async () => {},
  retryProfileLoad: () => {},
});

export function mapAuthErrorToArabic(error) {
  const code = String(error?.code || '').trim();
  switch (code) {
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/invalid-credential':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    case 'auth/user-not-found':
      return 'لا يوجد حساب مسجّل بهذا البريد الإلكتروني.';
    case 'auth/wrong-password':
      return 'كلمة المرور غير صحيحة.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب. يرجى التواصل مع المالك.';
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مستخدم بالفعل.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة، يجب أن تتكون من 6 أحرف على الأقل.';
    case 'auth/too-many-requests':
      return 'تم تجاوز عدد المحاولات المسموح بها، يرجى الانتظار قليلاً.';
    case 'auth/network-request-failed':
      return 'تعذّر الاتصال بالخادم، يرجى التحقق من شبكة الإنترنت.';
    case 'permission-denied':
    case 'auth/permission-denied':
      return 'ليس لديك صلاحية تنفيذ هذه العملية.';
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول بالبريد الإلكتروني غير مفعّل في إعدادات Firebase.';
    default: {
      const baseMsg = error?.message || 'حدث خطأ غير متوقع أثناء المصادقة.';
      return code ? `${baseMsg} (${code})` : baseMsg;
    }
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [authError, setAuthError] = useState('');
  const [approvalStatus, setApprovalStatus] = useState('approved');
  const [sessionNotice, setSessionNotice] = useState('');
  const [canBootstrapOwner, setCanBootstrapOwner] = useState(!isFirebaseConfigured);
  const [checkingBootstrap, setCheckingBootstrap] = useState(isFirebaseConfigured);
  const [retryNonce, setRetryNonce] = useState(0);

  const sessionStateRef = useRef({
    uid: '',
    localSessionId: '',
    pendingSubmitted: false,
    wasApproved: false,
    ownerSessionClaimed: false,
    forcingSignOut: false,
  });

  const clearSessionNotice = useCallback(() => {
    setSessionNotice('');
  }, []);

  const checkBootstrapAvailability = useCallback(async () => {
    if (!isFirebaseConfigured || !db) {
      setCanBootstrapOwner(true);
      setCheckingBootstrap(false);
      return;
    }
    setCheckingBootstrap(true);
    try {
      const bootstrapSnap = await getDoc(
        doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BOOTSTRAP)
      );
      setCanBootstrapOwner(!bootstrapSnap.exists());
    } catch {
      setCanBootstrapOwner(false);
    } finally {
      setCheckingBootstrap(false);
    }
  }, []);

  useEffect(() => {
    checkBootstrapAvailability();
  }, [checkBootstrapAvailability]);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        sessionStateRef.current = {
          uid: '',
          localSessionId: '',
          pendingSubmitted: false,
          wasApproved: false,
          ownerSessionClaimed: false,
          forcingSignOut: false,
        };
        setProfile(null);
        setApprovalStatus('approved');
        setLoading(false);
      } else {
        setLoading(true);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !db || !user) {
      return undefined;
    }

    let cancelled = false;
    let unsubDoc = () => {};

    async function watchUserDocument() {
      const localSessionId = await getOrCreateLocalSessionId();
      if (cancelled) return;

      if (sessionStateRef.current.uid !== user.uid) {
        sessionStateRef.current = {
          uid: user.uid,
          localSessionId,
          pendingSubmitted: false,
          wasApproved: false,
          ownerSessionClaimed: false,
          forcingSignOut: false,
        };
      } else {
        sessionStateRef.current.localSessionId = localSessionId;
      }

      const userRef = doc(db, COLLECTIONS.USERS, user.uid);
      unsubDoc = onSnapshot(
        userRef,
        (snap) => {
          if (cancelled) return;

          if (!snap.exists()) {
            setProfile(null);
            setAuthError('لم يتم العثور على ملف المستخدم في النظام. يرجى التواصل مع المالك.');
            setLoading(false);
            return;
          }

          const data = snap.data() || {};
          if (data.active !== true) {
            setProfile(null);
            setAuthError('هذا الحساب موقوف حالياً. يرجى مراجعة المالك لتفعيله.');
            setLoading(false);
            return;
          }

          if (data.role !== ROLES.OWNER && data.role !== ROLES.STAFF) {
            setProfile(null);
            setAuthError('صلاحية الحساب غير صالحة. يرجى التواصل مع المالك.');
            setLoading(false);
            return;
          }

          const resolvedProfile = {
            uid: user.uid,
            name: data.name || user.email || 'مستخدم',
            role: data.role,
            active: true,
            email: user.email || '',
          };

          // --- OWNER FLOW: immediate access + single active session ---
          if (data.role === ROLES.OWNER) {
            const remoteSession = String(data.activeSessionId || '').trim();
            if (
              sessionStateRef.current.ownerSessionClaimed &&
              remoteSession &&
              remoteSession !== localSessionId
            ) {
              if (!sessionStateRef.current.forcingSignOut) {
                sessionStateRef.current.forcingSignOut = true;
                setSessionNotice('تم تسجيل الدخول بحساب المالك من جهاز آخر.');
                setProfile(null);
                setLoading(false);
                void logoutOneSignalUser();
                if (auth) void signOut(auth);
              }
              return;
            }

            if (!sessionStateRef.current.ownerSessionClaimed) {
              sessionStateRef.current.ownerSessionClaimed = true;
              if (remoteSession !== localSessionId) {
                void setDoc(
                  userRef,
                  {
                    activeSessionId: localSessionId,
                    updatedAt: serverTimestamp(),
                  },
                  { merge: true }
                ).catch(() => {
                  // Never block owner offline access if session write fails
                });
              }
            }

            setProfile(resolvedProfile);
            setApprovalStatus('approved');
            setAuthError('');
            setLoading(false);
            return;
          }

          // --- STAFF FLOW: Owner Approval Gate ---
          const approvedSessionId = String(data.approvedSessionId || '').trim();
          const pendingSessionId = String(data.pendingSessionId || '').trim();
          const remoteStatus = String(data.approvalStatus || '').trim();

          if (approvedSessionId === localSessionId && remoteStatus === 'approved') {
            sessionStateRef.current.wasApproved = true;
            sessionStateRef.current.pendingSubmitted = false;
            setProfile(resolvedProfile);
            setApprovalStatus('approved');
            setAuthError('');
            setLoading(false);
            return;
          }

          const wasKickedAfterApproval =
            sessionStateRef.current.wasApproved &&
            (approvedSessionId !== localSessionId || remoteStatus !== 'approved');
          const wasRejectedWhileWaiting =
            sessionStateRef.current.pendingSubmitted &&
            (remoteStatus === 'rejected' || remoteStatus === 'revoked');

          if (wasKickedAfterApproval || wasRejectedWhileWaiting) {
            if (!sessionStateRef.current.forcingSignOut) {
              sessionStateRef.current.forcingSignOut = true;
              setSessionNotice(STAFF_ACCESS_DENIED_MESSAGE);
              setAuthError(STAFF_ACCESS_DENIED_MESSAGE);
              setApprovalStatus(remoteStatus || 'revoked');
              setProfile(null);
              setLoading(false);
              void logoutOneSignalUser();
              if (auth) void signOut(auth);
            }
            return;
          }

          setProfile(resolvedProfile);
          setApprovalStatus('pending');
          setAuthError('');
          setLoading(false);

          if (!sessionStateRef.current.pendingSubmitted) {
            sessionStateRef.current.pendingSubmitted = true;
            if (pendingSessionId !== localSessionId || remoteStatus !== 'pending') {
              void setDoc(
                userRef,
                {
                  pendingSessionId: localSessionId,
                  approvalStatus: 'pending',
                  pendingRequestedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => {
                // Keep waiting screen visible if temporarily offline
              });
            }
          }
        },
        (err) => {
          if (cancelled) return;
          setProfile(null);
          setAuthError(mapAuthErrorToArabic(err));
          setLoading(false);
        }
      );
    }

    void watchUserDocument();

    return () => {
      cancelled = true;
      unsubDoc();
    };
  }, [user, retryNonce]);

  useEffect(() => {
    if (profile?.role) {
      void tagOneSignalUserRole(profile.role, profile.uid);
    }
  }, [profile?.role, profile?.uid]);

  const signIn = useCallback(async (email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('يرجى إعداد ملف .env بمفاتيح Firebase أولاً لتسجيل الدخول.');
    }
    setAuthError('');
    setSessionNotice('');
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg = mapAuthErrorToArabic(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const setupFirstOwner = useCallback(async ({ name, email, password }) => {
    if (!isFirebaseConfigured || !auth || !db) {
      throw new Error('يرجى إعداد ملف .env بمفاتيح Firebase أولاً لإنشاء حساب المالك.');
    }
    const cleanName = (name || '').trim();
    if (cleanName.length < 2) {
      throw new Error('يرجى إدخال اسم المالك بشكل صحيح.');
    }
    setAuthError('');
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        currentUser = credential.user;
      } else {
        await currentUser.reload();
      }

      if (!currentUser.emailVerified) {
        await sendEmailVerification(currentUser);
        throw new Error(
          'تم إرسال رابط تأكيد إلى بريدك الإلكتروني. يرجى تأكيد البريد ثم الضغط على «إنشاء حساب المالك» مجدداً لإكمال التفعيل.'
        );
      }

      const uid = currentUser.uid;
      const batch = writeBatch(db);
      const userRef = doc(db, COLLECTIONS.USERS, uid);
      const bootstrapRef = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BOOTSTRAP);

      batch.set(userRef, {
        uid,
        name: cleanName,
        role: ROLES.OWNER,
        active: true,
        createdAt: serverTimestamp(),
      });
      batch.set(bootstrapRef, {
        ownerInitialized: true,
        initializedAt: serverTimestamp(),
      });

      await batch.commit();
      setCanBootstrapOwner(false);
      setRetryNonce((n) => n + 1);
    } catch (err) {
      const msg = mapAuthErrorToArabic(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    void logoutOneSignalUser();
    if (auth) {
      await signOut(auth);
    }
    setProfile(null);
    setApprovalStatus('approved');
    setAuthError('');
  }, []);

  const retryProfileLoad = useCallback(() => {
    if (user) {
      setLoading(true);
      setRetryNonce((n) => n + 1);
    }
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        authError,
        approvalStatus,
        sessionNotice,
        clearSessionNotice,
        canBootstrapOwner,
        checkingBootstrap,
        signIn,
        setupFirstOwner,
        signOutUser,
        retryProfileLoad,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
