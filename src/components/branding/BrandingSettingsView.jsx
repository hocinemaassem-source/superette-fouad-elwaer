import { useState, useRef, useEffect } from 'react';
import { Upload, RotateCcw, Save } from 'lucide-react';
import { StoreLogo } from '../StoreLogo';
import { useBranding } from '../../context/BrandingContext';
import { useToast } from '../ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { CardSkeleton } from '../ui/LoadingSkeleton';
import { APP_CONFIG } from '../../config/appConfig';

/**
 * Compresses an uploaded image file to a Base64 data URL under 100KB.
 */
function compressImageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة.'));
      img.onload = () => {
        const maxDim = APP_CONFIG.LOGO_MAX_DIMENSION;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.85;
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        while (dataUrl.length > APP_CONFIG.MAX_LOGO_BASE64_LENGTH && quality > 0.3) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > APP_CONFIG.MAX_LOGO_BASE64_LENGTH) {
          reject(new Error('حجم الصورة ما يزال أكبر من 100 كيلوبايت بعد الضغط.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function BrandingSettingsView() {
  const { storeName, logoBase64, loadingBranding, saveBranding } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting: saving, runWithLock } = useSubmitLock();
  const fileInputRef = useRef(null);

  const [draftName, setDraftName] = useState(storeName);
  const [draftLogo, setDraftLogo] = useState(logoBase64);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setDraftName(storeName);
      setDraftLogo(logoBase64);
    }
  }, [storeName, logoBase64, dirty]);

  if (loadingBranding) {
    return <CardSkeleton count={2} />;
  }

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToBase64(file);
      setDraftLogo(compressed);
      setDirty(true);
      showToast({ message: 'تم ضغط الشعار بنجاح، اضغط حفظ لتأكيد التغيير.', type: 'info' });
    } catch (err) {
      showToast({ message: err.message, type: 'error' });
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      try {
        await saveBranding({ storeName: draftName, logoBase64: draftLogo });
        await triggerLightHaptic();
        setDirty(false);
        showToast({ message: 'تم تحديث هوية وشعار المتجر بنجاح.', type: 'success' });
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حفظ الإعدادات.', type: 'error' });
      }
    });
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col items-center gap-4 text-center">
        <StoreLogo size="lg" logoOverride={draftLogo} nameOverride={draftName} />
        <p className="text-xs text-slate-500 dark:text-slate-400">
          يظهر الشعار في شاشة الدخول، الشريط العلوي، وشاشة التحميل (أقل من 100 كيلوبايت).
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-center gap-2 w-full">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>اختيار شعار جديد</span>
          </button>

          {draftLogo && (
            <button
              type="button"
              onClick={() => {
                setDraftLogo('');
                setDirty(true);
              }}
              className="min-h-[48px] px-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>الشعار الافتراضي</span>
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
        <div>
          <label
            htmlFor="store-name-input"
            className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
          >
            اسم السوبيرات
          </label>
          <input
            id="store-name-input"
            type="text"
            value={draftName}
            onChange={(e) => {
              setDraftName(e.target.value);
              setDirty(true);
            }}
            maxLength={80}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition"
        >
          <Save className="w-5 h-5" aria-hidden="true" />
          <span>{saving ? 'جاري الحفظ...' : 'حفظ الهوية والشعار'}</span>
        </button>
      </div>
    </form>
  );
}
