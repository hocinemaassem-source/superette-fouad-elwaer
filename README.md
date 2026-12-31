# سوبيرات فؤاد الواعر — تطبيق تسيير السوبيرات والمتابعة عن بُعد

تطبيق أندرويد مستقل (Capacitor) وPWA بواجهة عربية 100% (`dir="rtl"`) وعملة **الدينار الجزائري (`دج`)** لتسيير السوبيرات ومتابعة المالك عن بُعد في الوقت الحقيقي مع حماية ضد التلاعب.

## الميزات الرئيسية
- **صلاحيات منفصلة (Anti-Fraud):**
  - **المالك (`owner`):** لوحة متابعة فورية (KPI + التقرير المرتب)، تصدير Excel/CSV إلى Google Drive، إدارة الديون والموردين والمصاريف والنواقص، اعتماد طلبات التصحيح، وتخصيص الشعار والإشعارات.
  - **الموظف (`staff`):** واجهة إضافة سريعة فقط (تسجيل دين، تسديد، فاتورة مورد مع صورة البون `<120KB`، مصروف يومي، تنبيه نقص، إغلاق المناوبة) — **ممنوع من تعديل أو حذف السجلات المحفوظة**.
- **العمل بدون إنترنت (Offline-First):** تفعيل `persistentLocalCache` في Firestore + `@capacitor/preferences`.
- **تذكير واتساب بضغطة واحدة:** فتح `https://wa.me/213...` برسالة عربية جاهزة تحتوي على اسم السوبيرات والمبلغ وتاريخ الاستحقاق.
- **الإشعارات الفورية والنسخ الاحتياطي:** إشعارات Telegram وOneSignal + نسخ تلقائي إلى Google Sheets (Drive).

---

## 1. إعداد Firebase (`.env` و `firestore.rules`)

1. انسخ ملف القالب وأضف مفاتيح مشروع Firebase (لا ترفع `.env` إلى Git أبداً):
   ```bash
   cp .env.example .env
   ```
2. فعّل **Authentication (Email/Password)** و**Cloud Firestore** في Firebase Console.
3. انشر قواعد الحماية المشددة الموجودة في [`firestore.rules`](./firestore.rules) (تقييم أمان **5/5**):
   - قبل الإطلاق الأول، راجع البريد المصرّح له بالإعداد الأولي للمالك داخل دالة `isBootstrapOwner()` في `firestore.rules` وحدّثه ببريد المالك الفعلي.
   - يمكن استخدام شاشة **«إعداد حساب المالك لأول مرة»** عند أول تشغيل، ثم إضافة حسابات الموظفين في مجموعة `users/{uid}` بالقيم `{ uid, name, role: "staff", active: true, createdAt }`.

---

## 2. تغيير أيقونة التطبيق وشاشة البداية (Android APK)

تم تجهيز مجلد [`assets/`](./assets/) بالصور الافتراضية:
- `assets/icon-only.png` (`1024×1024`)
- `assets/splash.png` (`2732×2732`)

لتحديث أيقونة الـ APK وشاشة البداية بشعار متجر جديد، استبدل `assets/icon-only.png` (و`assets/splash.png`) ثم نفّذ:
```bash
npm run build
npx @capacitor/assets generate --android
npx cap sync android
```
كما يمكن للمالك تحديث الشعار الداخلي (`<StoreLogo />`) مباشرة من **المزيد ← الهوية والشعار** ليظهر فوراً على جميع الهواتف.

---

## 3. إعداد الإشعارات الفورية (Telegram و OneSignal) والنسخ الاحتياطي (Google Drive)

افتح من حساب المالك: **المزيد ← النسخ الاحتياطي / الإشعارات وDrive**:

- **Telegram Bot:** أنشئ بوت عبر `@BotFather` للحصول على `Bot Token`، واحصل على `Chat ID` الخاص بك، ثم أدخلهما واضغط **«اختبار الاتصال»** ثم **حفظ**.
- **OneSignal:** أنشئ تطبيقاً مجانياً في OneSignal، انسخ `App ID` و`REST API Key`، واضغط **«اختبار الاتصال»** ثم **حفظ**.
- **Google Sheets (Google Drive) التلقائي:**
  1. أنشئ جدولاً جديداً في Google Sheets.
  2. افتح **Extensions → Apps Script** والصق محتوى [`docs/google-sheets-backup.gs`](./docs/google-sheets-backup.gs).
  3. اضغط **Deploy → New deployment → Web app** (`Execute as: Me`، `Who has access: Anyone`).
  4. انسخ رابط الـ Web App وضعه في خانة **Google Apps Script Webhook** داخل التطبيق، واضغط **«اختبار الاتصال»** ثم **حفظ**.
  5. سيقوم السكربت تلقائياً بإنشاء التبويبات العربية الأربعة: `الكريدي`، `الموردين`، `المصاريف`، `إغلاق_الكيسة`.

---

## 4. بناء ملف APK (محلياً أو عبر GitHub Actions)

- **المتطلبات المثبتة:** Node.js `20`، Java JDK `17` (Temurin)، Gradle `8.7`، Android SDK `compileSdk 35` / `targetSdk 35` / `minSdk 24`.
- **بناء تلقائي عبر GitHub Actions:** الملف [`.github/workflows/build-apk.yml`](./.github/workflows/build-apk.yml) يبني APK تلقائياً عند كل دفع إلى `main` ويرفق ملف `SHA256SUMS.txt`.
  - أضف أسرار `VITE_FIREBASE_*` في إعدادات المستودع (`Settings → Secrets and variables → Actions`).
  - لتوقيع نسخة `Release APK`، أضف الأسرار: `ANDROID_KEYSTORE_BASE64`، `KEYSTORE_PASSWORD`، `KEY_ALIAS`، `KEY_PASSWORD`.

```bash
npm ci
npm test
npm run build
npx @capacitor/assets generate --android
npx cap sync android
cd android && ./gradlew assembleDebug
```
