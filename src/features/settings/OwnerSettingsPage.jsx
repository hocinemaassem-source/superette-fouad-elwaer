import { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Bell,
  ShieldCheck,
  Save,
  Send,
  Check,
  X,
  Users,
  CheckCircle2,
  ChevronDown,
  Settings2,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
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
import { updateCreditSettings } from '../credits/creditService';

const SECTIONS = [
  { id: 'branding', label: 'الشعار والهوية', icon: Palette },
  { id: 'integrations', label: 'الإشعارات وDrive', icon: Bell },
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

  // Notifications & Backup settings state
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [oneSignalAppId, setOneSignalAppId] = useState('');
  const [oneSignalRestKey, setOneSignalRestKey] = useState('');
  const [googleSheetsWebhookUrl, setGoogleSheetsWebhookUrl] = useState('');
  const [strictLimit, setStrictLimit] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const savingNotif = notifLock.isSubmitting;
  const savingBackup = backupLock.isSubmitting;
  const savingStrict = strictLock.isSubmitting;
  const [testingChannel, setTestingChannel] = useState('');
  const [processingCorrId, setProcessingCorrId] = useState('');
  const [showAdvancedDev, setShowAdvancedDev] = useState(false);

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
      if (!isFirebaseConfigured || !db) {
        setLoadingConfig(false);
        return;
      }
      try {
        const [notifSnap, backupSnap, creditsSnap] = await Promise.all([
          getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.NOTIFICATIONS)),
          getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BACKUP)),
          getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.CREDITS)),
        ]);
        if (!active) return;
        if (notifSnap.exists()) {
          const d = notifSnap.data();
          setTelegramBotToken(d.telegramBotToken || '');
          setTelegramChatId(d.telegramChatId || '');
          setOneSignalAppId(d.oneSignalAppId || '');
          setOneSignalRestKey(d.oneSignalRestKey || '');
        }
        if (backupSnap.exists()) {
          setGoogleSheetsWebhookUrl(backupSnap.data().googleSheetsWebhookUrl || '');
        }
        if (creditsSnap.exists()) {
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

  const handleSaveNotifications = async (e) => {
    e.preventDefault();
    await notifLock.runWithLock(async () => {
      if (!isFirebaseConfigured || !db) {
        showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
        return;
      }
      try {
        await setDoc(
          doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.NOTIFICATIONS),
          {
            telegramBotToken: telegramBotToken.trim(),
            telegramChatId: telegramChatId.trim(),
            oneSignalAppId: oneSignalAppId.trim(),
            oneSignalRestKey: oneSignalRestKey.trim(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await triggerLightHaptic();
        showToast({ message: 'تم حفظ إعدادات الإشعارات الفورية بنجاح.', type: 'success' });
      } catch {
        showToast({ message: 'تعذّر حفظ إعدادات الإشعارات.', type: 'error' });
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
        await setDoc(
          doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BACKUP),
          {
            googleSheetsWebhookUrl: cleanUrl,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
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

  const handleTestOneSignal = async () => {
    const cleanAppId = oneSignalAppId.trim();
    const cleanRestKey = oneSignalRestKey.trim();
    if (!cleanAppId || !cleanRestKey) {
      showToast({ message: 'أدخل OneSignal App ID و REST Key أولاً.', type: 'error' });
      return;
    }
    setTestingChannel('onesignal');
    try {
      const res = await notifyOperation(
        {
          operationLabel: 'اختبار الاتصال (OneSignal)',
          staffName: 'المالك',
          amount: 0,
          details: 'إشعار اختبار من تطبيق السوبيرات',
        },
        {
          settingsOverride: {
            oneSignalAppId: cleanAppId,
            oneSignalRestKey: cleanRestKey,
          },
        }
      );
      const osEntry = res.results?.[1];
      const osResult = osEntry?.status === 'fulfilled' ? osEntry.value : null;
      if (osResult?.ok) {
        if (osResult.noSubscribedPlayers) {
          showToast({
            message: 'تم التحقق من المفاتيح بنجاح (لا يوجد أجهزة مشتركة بعد)',
            type: 'success',
          });
        } else {
          showToast({ message: 'نجح اختبار OneSignal!', type: 'success' });
        }
      } else {
        const statusPart = osResult?.status ? `كود ${osResult.status}` : 'خطأ شبكة';
        const reasonPart =
          osResult?.errorMessage ||
          osEntry?.reason?.message ||
          'تعذّر الاتصال بخادم OneSignal';
        showToast({
          message: `فشل اختبار OneSignal (${statusPart}): ${reasonPart}`,
          type: 'error',
          duration: 6000,
        });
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

      {/* Section 2: Notifications & Google Drive Backup (Clean Owner summary + hidden Developer section) */}
      {section === 'integrations' && (
        <div className="space-y-4">
          {loadingConfig ? (
            <CardSkeleton count={2} />
          ) : (
            <>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                  حالة الإشعارات والنسخ الاحتياطي
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  يتم حفظ جميع البيانات تلقائياً في السحابة مع دعم الإشعارات الفورية والنسخ الاحتياطي
                  إلى Google Drive عند تفعيل الربط من طرف المطور.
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
                      oneSignalAppId && oneSignalRestKey
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    OneSignal: {oneSignalAppId && oneSignalRestKey ? 'مربوط' : 'غير مفعّل'}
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

              {/* Collapsible Advanced Developer Section (hidden by default) */}
              <button
                type="button"
                aria-expanded={showAdvancedDev}
                onClick={() => setShowAdvancedDev((prev) => !prev)}
                className="w-full min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-start transition"
              >
                <span className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  <Settings2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>إعدادات الربط المتقدمة (للمطور)</span>
                </span>
                <ChevronDown
                  className={`w-5 h-5 text-slate-400 transition-transform ${
                    showAdvancedDev ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {showAdvancedDev && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleSaveNotifications}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
                  >
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                      إعدادات الإشعارات الفورية (Telegram & OneSignal)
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

                    <button
                      type="button"
                      disabled={testingChannel === 'telegram'}
                      onClick={handleTestTelegram}
                      className="w-full min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-2"
                    >
                      <Send className="w-4 h-4 text-emerald-600" />
                      <span>
                        {testingChannel === 'telegram'
                          ? 'جاري اختبار Telegram...'
                          : 'اختبار الاتصال (Telegram)'}
                      </span>
                    </button>

                    <hr className="border-slate-200 dark:border-slate-800" />

                    <div>
                      <label
                        htmlFor="os-appid-input"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        OneSignal App ID
                      </label>
                      <input
                        id="os-appid-input"
                        type="text"
                        dir="ltr"
                        value={oneSignalAppId}
                        onChange={(e) => setOneSignalAppId(e.target.value)}
                        placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                        className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="os-key-input"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        OneSignal REST API Key
                      </label>
                      <input
                        id="os-key-input"
                        type="password"
                        dir="ltr"
                        value={oneSignalRestKey}
                        onChange={(e) => setOneSignalRestKey(e.target.value)}
                        placeholder="os_v2_app_..."
                        className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={testingChannel === 'onesignal'}
                        onClick={handleTestOneSignal}
                        className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                      >
                        <Send className="w-4 h-4 text-emerald-600" />
                        <span>اختبار الاتصال</span>
                      </button>

                      <button
                        type="submit"
                        disabled={savingNotif}
                        className="min-h-[48px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                      >
                        <Save className="w-4 h-4" />
                        <span>{savingNotif ? 'جاري الحفظ...' : 'حفظ الإشعارات'}</span>
                      </button>
                    </div>
                  </form>

                  <form
                    onSubmit={handleSaveBackup}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
                  >
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
                      النسخ الاحتياطي التلقائي (Google Sheets / Drive)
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
                        <span>اختبار الاتصال</span>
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
                </div>
              )}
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
