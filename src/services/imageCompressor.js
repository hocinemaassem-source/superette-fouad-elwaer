import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { APP_CONFIG } from '../config/appConfig';

export function isNativeCameraAvailable() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Estimates raw byte size of a Base64 data URL.
 */
export function estimateDataUrlBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.ceil((base64.length * 3) / 4);
}

/**
 * Compresses an image data URL via HTML5 Canvas to max width 800px,
 * JPEG quality 0.6 (stepping down if needed), strictly under 120KB.
 */
export function compressDataUrlToReceipt(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('تعذّرت معالجة الصورة المختارة.'));
    img.onload = () => {
      const maxWidth = APP_CONFIG.RECEIPT_MAX_WIDTH;
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      let quality = APP_CONFIG.RECEIPT_JPEG_QUALITY;
      let output = canvas.toDataURL('image/jpeg', quality);

      while (
        estimateDataUrlBytes(output) > APP_CONFIG.RECEIPT_MAX_BYTES &&
        quality > 0.25
      ) {
        quality = Math.max(0.25, Number((quality - 0.1).toFixed(2)));
        output = canvas.toDataURL('image/jpeg', quality);
      }

      if (output.length > APP_CONFIG.RECEIPT_MAX_BASE64_LENGTH) {
        reject(new Error('حجم صورة البون ما يزال أكبر من 120 كيلوبايت بعد الضغط.'));
        return;
      }

      resolve(output);
    };
    img.src = dataUrl;
  });
}

/**
 * Compresses a File/Blob from `<input type="file">` into a <120KB Base64 JPEG.
 */
export function compressFileToReceipt(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('لم يتم اختيار أي صورة.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّرت قراءة ملف الصورة.'));
    reader.onload = () => {
      compressDataUrlToReceipt(String(reader.result || ''))
        .then(resolve)
        .catch(reject);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Captures a receipt photo via @capacitor/camera on Android and compresses it (<120KB).
 * Returns null on web so caller can trigger `<input type="file" capture="environment">`.
 */
export async function captureNativeReceiptPhoto() {
  if (!isNativeCameraAvailable()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 70,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Prompt,
    width: APP_CONFIG.RECEIPT_MAX_WIDTH,
  });

  if (!photo?.dataUrl) {
    return null;
  }

  return compressDataUrlToReceipt(photo.dataUrl);
}
