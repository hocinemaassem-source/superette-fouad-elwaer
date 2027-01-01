import { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Bell,
  BellRing,
  ShieldCheck,
  Save,
  Send,
  Check,
  X,
  Users,
  CheckCircle2,
  RefreshCw,
  ChevronDown,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import {
  APP_CONFIG,
  COLLECTIONS,
  ROLE_LABELS,
  SETTINGS_DOCS,
} from '../../config/appConfig';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { useToast } from '../../components/ui/ToastContext';
import { BrandingSettingsView } from '../../components/branding/BrandingSettingsView';
import { CardSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { notifyOperation } from '../../services/notifier';
import { sendToGoogleSheetsBackup } from '../../services/sheetsBackup';
import {
  hydrateIntegrationsConfig,
  saveIntegrationsConfig,
} from '../../services/integrationsConfig';
import {
  enableOneSignalNotifications,
  getOneSignalDiagnostics,
  getOneSignalLogs,
  subscribeOneSignalDiagnostics,
} from '../../services/oneSignalNative';
import { updateCreditSettings } from '../credits/creditService';

const SECTIONS = [
  { id: 'branding', label: 'الشعار والهوية', icon: Palette },
  { id: 'integrations', label: 'Telegram وDrive', icon: Bell },
  { id: 'governance', label: 'الحوكمة والموظفون', icon: ShieldCheck },
];

export function OwnerSettingsPage({ initialSection = 'branding' }) {
  const { showToast } = useToast();
  const notifLock = useSubmitLock();
  const backupLock = useSubmitLock();
  const strictLock = useSubmitLock();
  const corrRef = useRef(false);
  const [section, setSection] = useState(
    SECTIONS.some((s) => s.id === initialSection) ? initialSection : 'branding'
  );

  // Client-editable integrations state (Telegram & Google Drive only; OneSignal is permanent & hidden)
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [googleSheetsWebhookUrl, setGoogleSheetsWebhookUrl] = useState('');
  const [strictLimit, setStrictLimit] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const savingNotif = notifLock.isSubmitting;
  const savingBackup = backupLock.isSubmitting;
  const savingStrict = strictLock.isSubmitting;
  const [testingChannel, setTestingChannel] = useState('');
  const [processingCorrId, setProcessingCorrId] = useState('');
  const [loadingPushDiag, setLoadingPushDiag] = useState(true);
  const [enablingPush, setEnablingPush] = useState(false);
  const [showAdvancedDiag, setShowAdvancedDiag] = useState(false);
  const [oneSignalLogs, setOneSignalLogs] = useState('');
  const [oneSignalLogsError, setOneSignalLogsError] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [pushDiag, setPushDiag] = useState({
    supported: false,
    pluginDetected: false,
    initialized: false,
    permissionGranted: false,
    optedIn: false,
    subscriptionId: '',
    tokenPresent: false,
    fcmStatus: '',
    nativeStatus: {
      ok: false,
      id: '',
      token: '',
      optedIn: false,
      error: '',
    },
    lastError: '',
  });

  // Governance live queries
  const correctionsQuery = useFirestoreCollection(COLLECTIONS.CORRECTION_REQUESTS, {
    maxItems: 50,
    orderField: 'createdAt',
  });
  const usersQuery = useFirestoreCollection(COLLECTIONS.USERS, {
    maxItems: 50,
    orderField: 'createdAt',
  });

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      try {
        const [integrations, creditsSnap] = await Promise.all([
          hydrateIntegrationsConfig(),
          isFirebaseConfigured && db
            ? getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.CREDITS)).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!active) return;
        setTelegramBotToken(integrations.telegramBotToken || '');
        setTelegramChatId(integrations.telegramChatId || '');
        setGoogleSheetsWebhookUrl(integrations.googleSheetsWebhookUrl || '');
        if (creditsSnap?.exists?.()) {
          setStrictLimit(Boolean(creditsSnap.data().strictLimit));
        }
      } catch {
        // Keep clean defaults
      } finally {
        if (active) setLoadingConfig(false);
      }
    }
    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadPushDiag() {
      try {
        const status = await getOneSignalDiagnostics();
        if (active && status) {
          setPushDiag(status);
          if (status.supported) {
            setLoadingLogs(true);
            const logsRes = await getOneSignalLogs();
            if (active) {
              setOneSignalLogs(logsRes.logs || '');
              setOneSignalLogsError(logsRes.error || '');
            }
          }
        }
      } finally {
        if (active) {
          setLoadingPushDiag(false);
          setLoadingLogs(false);
        }
      }
    }
    void loadPushDiag();
    const unsubscribe = subscribeOneSignalDiagnostics((partial) => {
      if (!active || !partial) return;
      setPushDiag((prev) => ({ ...prev, ...partial }));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleRefreshOneSignalLogs = async () => {
    setLoadingLogs(true);
    try {
      const [status, logsRes] = await Promise.all([
        getOneSignalDiagnostics(),
        getOneSignalLogs(),
      ]);
      if (status) {
        setPushDiag(status);
      }
      setOneSignalLogs(logsRes.logs || '');
      setOneSignalLogsError(logsRes.error || '');
      await triggerLightHaptic();
      if (!status?.supported) {
        showToast({
          message: 'سجل OneSignal متاح داخل تطبيق Android فقط.',
          type: 'info',
        });
      } else if (logsRes.error) {
        showToast({
          message: `تعذّر قراءة السجل أو الوصول إلى OneSignal: ${logsRes.error}`,
          type: 'error',
        });
      } else {
        showToast({
          message: 'تم تحديث سجل OneSignal.',
          type: 'success',
        });
      }
    } catch (err) {
      const message = err?.message || 'تعذّر تحديث سجل OneSignal.';
      setOneSignalLogsError(message);
      showToast({ message, type: 'error' });
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleEnablePushNotifications = async () => {
    setEnablingPush(true);
    try {
      const next = await enableOneSignalNotifications();
      setPushDiag(next);
      if (next.supported) {
        setLoadingLogs(true);
        try {
          const logsRes = await getOneSignalLogs();
          setOneSignalLogs(logsRes.logs || '');
          setOneSignalLogsError(logsRes.error || '');
        } finally {
          setLoadingLogs(false);
        }
      }
      await triggerLightHaptic();
      const resolvedSubId = next.subscriptionId || next.nativeStatus?.id || '';
      const resolvedOptedIn = Boolean(next.permissionGranted || next.nativeStatus?.optedIn);
      if (!next.supported) {
        showToast({
          message: 'تسجيل إشعارات الدفع يعمل داخل تطبيق Android فقط.',
          type: 'info',
        });
      } else if (next.lastError && !resolvedSubId) {
        showToast({
          message: `حدث خطأ أثناء تفعيل الإشعارات: ${next.lastError}`,
          type: 'error',
        });
      } else if (next.nativeStatus?.error && !resolvedSubId) {
        showToast({
          message: `حدث خطأ أصلي أثناء تفعيل الإشعارات: ${next.nativeStatus.error}`,
          type: 'error',
        });
      } else if (resolvedOptedIn && resolvedSubId) {
        showToast({
          message: 'تم تفعيل الإشعارات وتسجيل الجهاز بنجاح.',
          type: 'success',
        });
      } else if (next.permissionGranted) {
        showToast({
          message: 'تم منح إذن الإشعارات — جاري تسجيل الجهاز لدى OneSignal...',
          type: 'info',
        });
      } else {
        showToast({
          message: 'لم يتم منح إذن الإشعارات بعد. يرجى السماح بها من إعدادات الهاتف.',
          type: 'error',
        });
      }
    } catch (err) {
      const message = err?.message || 'تعذّر تفعيل الإشعارات حالياً. يرجى المحاولة مرة أخرى.';
      setPushDiag((prev) => ({ ...prev, lastError: message }));
      showToast({
        message,
        type: 'error',
      });
    } finally {
      setEnablingPush(false);
    }
  };

  const handleSaveTelegram = async (e) => {
    e.preventDefault();
    await notifLock.runWithLock(async () => {
      if (!isFirebaseConfigured || !db) {
        showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
        return;
      }
      try {
        await saveIntegrationsConfig({
          telegramBotToken: telegramBotToken.trim(),
          telegramChatId: telegramChatId.trim(),
        });
        await triggerLightHaptic();
        showToast({ message: 'تم حفظ إعدادات Telegram بنجاح ومزامنتها سحابياً.', type: 'success' });
      } catch {
        showToast({ message: 'تعذّر حفظ إعدادات Telegram.', type: 'error' });
      }
    });
  };

  const handleSaveBackup = async (e) => {
    e.preventDefault();
    await backupLock.runWithLock(async () => {
      if (!isFirebaseConfigured || !db) {
        showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
        return;
      }
      const cleanUrl = googleSheetsWebhookUrl.trim();
      if (cleanUrl && !cleanUrl.startsWith('https://')) {
        showToast({ message: 'يجب أن يبدأ رابط Google Sheets بـ https://', type: 'error' });
        return;
      }
      try {
        await saveIntegrationsConfig({
          googleSheetsWebhookUrl: cleanUrl,
        });
        await triggerLightHaptic();
        showToast({ message: 'تم حفظ رابط النسخ الاحتياطي في Google Drive.', type: 'success' });
      } catch {
        showToast({ message: 'تعذّر حفظ رابط النسخ الاحتياطي.', type: 'error' });
      }
    });
  };

  const handleTestTelegram = async () => {
    if (!telegramBotToken.trim() || !telegramChatId.trim()) {
      showToast({ message: 'أدخل Telegram Bot Token و Chat ID أولاً.', type: 'error' });
      return;
    }
    setTestingChannel('telegram');
    try {
      const res = await notifyOperation(
        {
          operationLabel: 'اختبار الاتصال (Telegram)',
          staffName: 'المالك',
          amount: 0,
          details: 'رسالة اختبار ناجحة من تطبيق السوبيرات',
        },
        {
          settingsOverride: {
            telegramBotToken: telegramBotToken.trim(),
            telegramChatId: telegramChatId.trim(),
          },
        }
      );
      const tgResult = res.results?.[0]?.value;
      if (tgResult?.ok) {
        showToast({ message: 'نجح اختبار Telegram! تحقق من رسائلك.', type: 'success' });
      } else {
        showToast({ message: 'فشل إرسال رسالة اختبار Telegram. تحقق من التوكن وChat ID.', type: 'error' });
      }
    } finally {
      setTestingChannel('');
    }
  };

  const handleTestSheets = async () => {
    const cleanUrl = googleSheetsWebhookUrl.trim();
    if (!cleanUrl.startsWith('https://')) {
      showToast({ message: 'أدخل رابط Google Apps Script يبدأ بـ https:// أولاً.', type: 'error' });
      return;
    }
    setTestingChannel('sheets');
    try {
      const res = await sendToGoogleSheetsBackup(
        {
          type: 'EXPENSE',
          staffName: 'المالك',
          title: 'اختبار الاتصال',
          amount: 0,
          remaining: 0,
          note: `اختبار مزامنة ${APP_CONFIG.APP_NAME}`,
        },
        { webhookUrlOverride: cleanUrl }
      );
      if (res.sent) {
        showToast({ message: 'تم إرسال صف الاختبار إلى Google Sheets بنجاح.', type: 'success' });
      } else {
        showToast({ message: 'تعذّر الاتصال برابط Google Sheets.', type: 'error' });
      }
    } finally {
      setTestingChannel('');
    }
  };

  const handleCorrectionDecision = async (reqId, status) => {
    if (!isFirebaseConfigured || !db || corrRef.current) return;
    corrRef.current = true;
    setProcessingCorrId(reqId);
    try {
      await updateDoc(doc(db, COLLECTIONS.CORRECTION_REQUESTS, reqId), {
        status,
        reviewedAt: serverTimestamp(),
      });
      await triggerLightHaptic();
      showToast({
        message: status === 'approved' ? 'تم اعتماد طلب التصحيح.' : 'تم رفض طلب التصحيح.',
        type: 'success',
      });
    } catch {
      showToast({ message: 'تعذّر تحديث حالة طلب التصحيح.', type: 'error' });
    } finally {
      corrRef.current = false;
      setProcessingCorrId('');
    }
  };

  const handleToggleStrict = async () => {
    await strictLock.runWithLock(async () => {
      try {
        const next = !strictLimit;
        await updateCreditSettings({
          strictLimit: next,
          defaultCreditLimit: APP_CONFIG.DEFAULT_CREDIT_LIMIT,
        });
        await triggerLightHaptic();
        setStrictLimit(next);
        showToast({
          message: next ? 'تم تفعيل السقف الصارم للكريدي.' : 'تم تعطيل السقف الصارم.',
          type: 'success',
        });
      } catch (err) {
        showToast({ message: err.message || 'تعذّر تحديث السقف الصارم.', type: 'error' });
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* Section Tabs */}
      <div className="grid grid-cols-3 gap-2">
        {SECTIONS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[48px] px-2 rounded-xl text-[11px] font-extrabold border flex flex-col items-center justify-center gap-1 transition ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span className="truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Section 1: Store Logo & Branding */}
      {section === 'branding' && <BrandingSettingsView />}

      {/* Section 2: Push Diagnostics + Client-Editable Telegram & Google Drive Backup */}
      {section === 'integrations' && (
        <div className="space-y-4">
          <section
            aria-label="حالة إشعارات الدفع OneSignal"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
          >
            {(() => {
              const isOneSignalActive = Boolean(
                (pushDiag.permissionGranted &&
                  (pushDiag.subscriptionId || pushDiag.nativeStatus?.id || pushDiag.optedIn)) ||
                  (pushDiag.nativeStatus?.optedIn && pushDiag.nativeStatus?.id)
              );

              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <BellRing className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50 truncate">
                        حالة تسجيل إشعارات الهاتف (OneSignal)
                      </h3>
                    </div>

                    {loadingPushDiag ? (
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
                        جاري التحقق...
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-extrabold px-2.5 py-1 rounded-full shrink-0 ${
                          isOneSignalActive
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {isOneSignalActive ? 'مفعّلة' : 'غير مفعّلة'}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={enablingPush}
                    onClick={handleEnablePushNotifications}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-60 transition"
                  >
                    <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{enablingPush ? 'جاري التفعيل...' : 'تفعيل الإشعارات'}</span>
                  </button>

                  <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      aria-expanded={showAdvancedDiag}
                      onClick={() => setShowAdvancedDiag((prev) => !prev)}
                      className="w-full min-h-[44px] px-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 transition"
                    >
                      <span>تشخيص متقدم (للمطور)</span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform ${showAdvancedDiag ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </button>

                    {showAdvancedDiag && (
                      <div className="mt-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-600 dark:text-slate-300">
                            إضافة النظام (Native Plugin):
                          </span>
                          <span
                            className={`font-extrabold px-2.5 py-1 rounded-full ${
                              pushDiag.pluginDetected
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {pushDiag.pluginDetected ? 'موجود' : 'غير موجود'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-600 dark:text-slate-300">
                            إذن الإشعارات:
                          </span>
                          <span
                            className={`font-extrabold px-2.5 py-1 rounded-full ${
                              pushDiag.permissionGranted
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {pushDiag.permissionGranted ? 'نعم' : 'لا'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-600 dark:text-slate-300">
                            حالة التوكن (Push Token):
                          </span>
                          <span
                            className={`font-extrabold px-2.5 py-1 rounded-full ${
                              pushDiag.tokenPresent
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {pushDiag.tokenPresent ? 'موجود' : 'غير موجود'}
                          </span>
                        </div>

                        <div
                          className={`rounded-xl border px-3 py-2 space-y-1 ${
                            pushDiag.fcmStatus?.startsWith('FCM OK:')
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900'
                              : pushDiag.fcmStatus?.startsWith('FCM ERROR:')
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200/70 dark:border-slate-800'
                          }`}
                        >
                          <p className="font-bold text-slate-600 dark:text-slate-400">
                            حالة FCM (FCM Status):
                          </p>
                          <p
                            dir="ltr"
                            className={`font-mono text-[11px] break-all text-left select-all ${
                              pushDiag.fcmStatus?.startsWith('FCM OK:')
                                ? 'text-emerald-800 dark:text-emerald-200'
                                : pushDiag.fcmStatus?.startsWith('FCM ERROR:')
                                  ? 'text-rose-800 dark:text-rose-200'
                                  : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {pushDiag.fcmStatus || 'غير متاح خارج تطبيق Android'}
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-3 py-2 space-y-1">
                          <p className="font-bold text-slate-600 dark:text-slate-400">
                            معرّف الاشتراك (Push Subscription ID):
                          </p>
                          <p
                            dir="ltr"
                            className="font-mono text-[11px] text-slate-900 dark:text-slate-100 break-all text-left select-all"
                          >
                            {pushDiag.subscriptionId || 'غير مسجّل بعد'}
                          </p>
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5 space-y-2">
                          <p className="font-bold text-slate-700 dark:text-slate-300">
                            حالة OneSignal الأصلية (Native SDK):
                          </p>

                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-600 dark:text-slate-400">
                              حالة الاشتراك الأصلية (Native OptedIn):
                            </span>
                            <span
                              className={`font-extrabold px-2.5 py-0.5 rounded-full ${
                                pushDiag.nativeStatus?.optedIn
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              }`}
                            >
                              {!pushDiag.supported
                                ? 'غير متاح'
                                : pushDiag.nativeStatus?.optedIn
                                  ? 'نعم'
                                  : 'لا'}
                            </span>
                          </div>

                          <div className="space-y-0.5">
                            <p className="font-bold text-slate-600 dark:text-slate-400">
                              معرّف الاشتراك الأصلي (Native ID):
                            </p>
                            <p
                              dir="ltr"
                              className="font-mono text-[11px] text-slate-900 dark:text-slate-100 break-all text-left select-all"
                            >
                              {!pushDiag.supported
                                ? 'غير متاح خارج تطبيق Android'
                                : pushDiag.nativeStatus?.id || 'غير مسجّل بعد'}
                            </p>
                          </div>

                          <div className="space-y-0.5">
                            <p className="font-bold text-slate-600 dark:text-slate-400">
                              التوكن الأصلي (Native Token):
                            </p>
                            <p
                              dir="ltr"
                              className="font-mono text-[11px] text-slate-900 dark:text-slate-100 break-all text-left select-all"
                            >
                              {!pushDiag.supported
                                ? 'غير متاح خارج تطبيق Android'
                                : pushDiag.nativeStatus?.token || 'غير موجود'}
                            </p>
                          </div>

                          {pushDiag.supported && pushDiag.nativeStatus?.error && (
                            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-2.5 py-1.5 space-y-0.5">
                              <p className="font-bold text-rose-700 dark:text-rose-300">
                                خطأ Native SDK:
                              </p>
                              <p
                                dir="ltr"
                                className="font-mono text-[11px] text-rose-800 dark:text-rose-200 break-all text-left select-all"
                              >
                                {pushDiag.nativeStatus.error}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-3 py-2 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-bold text-slate-700 dark:text-slate-300">
                              سجل OneSignal (Logs)
                            </p>
                            <button
                              type="button"
                              disabled={loadingLogs}
                              onClick={handleRefreshOneSignalLogs}
                              aria-label="تحديث سجل OneSignal"
                              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition shrink-0"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 shrink-0 ${loadingLogs ? 'animate-spin' : ''}`}
                                aria-hidden="true"
                              />
                              <span>{loadingLogs ? 'جاري...' : 'تحديث'}</span>
                            </button>
                          </div>

                          <pre
                            dir="ltr"
                            className={`max-h-48 overflow-y-auto rounded-lg border px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-left select-all ${
                              oneSignalLogsError
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                                : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {loadingLogs
                              ? 'جاري قراءة سجل OneSignal...'
                              : !pushDiag.supported
                                ? 'غير متاح خارج تطبيق Android'
                                : oneSignalLogs || oneSignalLogsError || 'لا توجد أسطر سجل لـ OneSignal حالياً. اضغط "تحديث" بعد تفعيل الإشعارات.'}
                          </pre>
                        </div>

                        {pushDiag.lastError && (
                          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2 space-y-1">
                            <p className="font-bold text-rose-700 dark:text-rose-300">
                              آخر خطأ (Last Error):
                            </p>
                            <p
                              dir="ltr"
                              className="font-mono text-[11px] text-rose-800 dark:text-rose-200 break-all text-left select-all"
                            >
                              {pushDiag.lastError}
                            </p>
                          </div>
                        )}

                        {!pushDiag.supported && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            ملاحظة: تسجيل إشعارات الدفع الأصلي يعمل داخل تطبيق Android المثبت.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </section>

          {loadingConfig ? (
            <CardSkeleton count={2} />
          ) : (
            <>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                  ربط Telegram و Google Drive
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  أدخل بياناتك مرة واحدة فقط وسيتم مزامنتها تلقائياً على جميع أجهزتك عبر السحابة.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                      telegramBotToken && telegramChatId
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    Telegram: {telegramBotToken && telegramChatId ? 'مربوط' : 'غير مفعّل'}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                      googleSheetsWebhookUrl
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    Google Drive: {googleSheetsWebhookUrl ? 'مربوط' : 'غير مفعّل'}
                  </span>
                </div>
              </div>

              <form
                onSubmit={handleSaveTelegram}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                  إشعارات Telegram
                </h3>

                <div>
                  <label
                    htmlFor="tg-token-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Telegram Bot Token
                  </label>
                  <input
                    id="tg-token-input"
                    type="password"
                    dir="ltr"
                    value={telegramBotToken}
                    onChange={(e) => setTelegramBotToken(e.target.value)}
                    placeholder="123456:ABC-DEF..."
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tg-chat-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Telegram Chat ID
                  </label>
                  <input
                    id="tg-chat-input"
                    type="text"
                    dir="ltr"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    placeholder="123456789"
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={testingChannel === 'telegram'}
                    onClick={handleTestTelegram}
                    className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-4 h-4 text-emerald-600" />
                    <span>
                      {testingChannel === 'telegram' ? 'جاري الاختبار...' : 'اختبار الاتصال (Telegram)'}
                    </span>
                  </button>

                  <button
                    type="submit"
                    disabled={savingNotif}
                    className="min-h-[48px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingNotif ? 'جاري الحفظ...' : 'حفظ Telegram'}</span>
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleSaveBackup}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                  النسخ الاحتياطي التلقائي (Google Drive / Sheets)
                </h3>

                <div>
                  <label
                    htmlFor="sheets-webhook-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    رابط Google Apps Script Webhook
                  </label>
                  <input
                    id="sheets-webhook-input"
                    type="url"
                    dir="ltr"
                    value={googleSheetsWebhookUrl}
                    onChange={(e) => setGoogleSheetsWebhookUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={testingChannel === 'sheets'}
                    onClick={handleTestSheets}
                    className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-4 h-4 text-emerald-600" />
                    <span>{testingChannel === 'sheets' ? 'جاري الاختبار...' : 'اختبار الاتصال'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={savingBackup}
                    className="min-h-[48px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingBackup ? 'جاري الحفظ...' : 'حفظ الرابط'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      )}

      {/* Section 3: Governance (Correction Approvals, Staff List, Strict Limit) */}
      {section === 'governance' && (
        <div className="space-y-4">
          {/* Strict Limit Toggle */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                السقف الصارم للكريدي
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يمنع الموظف من تسجيل دين جديد إذا تجاوز سقف الزبون.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={strictLimit}
              disabled={savingStrict}
              onClick={handleToggleStrict}
              className={`min-h-[48px] px-4 rounded-xl text-xs font-extrabold shrink-0 disabled:opacity-60 ${
                strictLimit
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {savingStrict ? 'جاري الحفظ...' : strictLimit ? 'مفعّل' : 'تفعيل'}
            </button>
          </div>

          {/* Correction Requests Queue */}
          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
              طلبات التصحيح من الموظفين
            </h3>
            {correctionsQuery.loading ? (
              <CardSkeleton count={2} />
            ) : correctionsQuery.error ? (
              <ErrorBanner message={correctionsQuery.error} onRetry={correctionsQuery.retry} />
            ) : correctionsQuery.items.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="لا توجد طلبات تصحيح"
                description="عندما يطلب الموظف تصحيح سجل محفوظ سيظهر هنا لاعتماده أو رفضه."
              />
            ) : (
              <ul className="space-y-2.5">
                {correctionsQuery.items.map((req) => (
                  <li
                    key={req.id}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          {req.reason}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          الموظف: {req.createdByName || 'موظف'} • القسم: {req.targetCollection}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : req.status === 'rejected'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {req.status === 'approved'
                          ? 'معتمد'
                          : req.status === 'rejected'
                            ? 'مرفوض'
                            : 'قيد المراجعة'}
                      </span>
                    </div>

                    {req.status === 'pending' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={processingCorrId === req.id}
                          onClick={() => handleCorrectionDecision(req.id, 'approved')}
                          className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>اعتماد</span>
                        </button>
                        <button
                          type="button"
                          disabled={processingCorrId === req.id}
                          onClick={() => handleCorrectionDecision(req.id, 'rejected')}
                          className="min-h-[48px] rounded-xl bg-rose-600 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                        >
                          <X className="w-4 h-4" />
                          <span>رفض</span>
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Staff Accounts List */}
          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              <span>حسابات المستخدمين والموظفين</span>
            </h3>
            {usersQuery.loading ? (
              <CardSkeleton count={2} />
            ) : usersQuery.error ? (
              <ErrorBanner message={usersQuery.error} onRetry={usersQuery.retry} />
            ) : usersQuery.items.length === 0 ? (
              <EmptyState
                icon={Users}
                title="لا توجد حسابات إضافية"
                description="أضف حسابات الموظفين في مجموعة users لمتابعة صلاحياتهم."
              />
            ) : (
              <ul className="space-y-2">
                {usersQuery.items.map((u) => (
                  <li
                    key={u.id}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {u.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {ROLE_LABELS[u.role] || u.role}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                        u.active
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {u.active ? 'مفعّل' : 'موقوف'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
