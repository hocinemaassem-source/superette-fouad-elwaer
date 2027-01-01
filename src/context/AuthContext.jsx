import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase/config';
import { COLLECTIONS, ROLES, SETTINGS_DOCS } from '../config/appConfig';

const AuthContext = createContext({
  user: null,
  profile: null,
  loading: true,
  authError: '',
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
  const [canBootstrapOwner, setCanBootstrapOwner] = useState(!isFirebaseConfigured);
  const [checkingBootstrap, setCheckingBootstrap] = useState(isFirebaseConfigured);

  const checkBootstrapAvailability = useCallback(async () => {
    if (!isFirebaseConfigured || !db) {
      setCanBootstrapOwner(true);
      setCheckingBootstrap(false);
      return;
    }
    setCheckingBootstrap(true);
    try {
      const bootstrapRef = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BOOTSTRAP);
      const snap = await getDoc(bootstrapRef);
      setCanBootstrapOwner(!snap.exists() || !snap.data()?.ownerInitialized);
    } catch {
      // If offline or rules restrict pre-check, keep option hidden unless unconfigured
      setCanBootstrapOwner(false);
    } finally {
      setCheckingBootstrap(false);
    }
  }, []);

  const loadUserProfile = useCallback(async (firebaseUser) => {
    if (!firebaseUser || !db) {
      setProfile(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setAuthError('');
    try {
      const userRef = doc(db, COLLECTIONS.USERS, firebaseUser.uid);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        setProfile(null);
        setAuthError('لم يتم العثور على ملف المستخدم في النظام. يرجى التواصل مع المالك.');
        setLoading(false);
        return;
      }

      const data = snap.data();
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

      setProfile({
        uid: firebaseUser.uid,
        name: data.name || firebaseUser.email || 'مستخدم',
        role: data.role,
        active: true,
        email: firebaseUser.email || '',
      });
    } catch (err) {
      setProfile(null);
      setAuthError(mapAuthErrorToArabic(err));
    } finally {
      setLoading(false);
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
      if (firebaseUser) {
        loadUserProfile(firebaseUser);
      } else {
        setProfile(null);
        setAuthError('');
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [loadUserProfile]);

  const signIn = useCallback(async (email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('يرجى إعداد ملف .env بمفاتيح Firebase أولاً لتسجيل الدخول.');
    }
    setAuthError('');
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
      await loadUserProfile(currentUser);
    } catch (err) {
      const msg = mapAuthErrorToArabic(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [loadUserProfile]);

  const signOutUser = useCallback(async () => {
    if (auth) {
      await signOut(auth);
    }
    setUser(null);
    setProfile(null);
    setAuthError('');
  }, []);

  const retryProfileLoad = useCallback(() => {
    if (user) {
      loadUserProfile(user);
    }
  }, [user, loadUserProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        authError,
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
