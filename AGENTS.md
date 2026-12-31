# AGENTS.md — Android APK (Capacitor) & PWA Project Invariants

These rules are permanent project invariants. Every change, feature, bug fix, and refactor in this repository must comply with them.

## 1. Target Platform & UX Standards

- **Mobile-first Android APK (Capacitor) & PWA:** Design and verify all layouts primarily for `360px`–`430px` viewports, scaling cleanly to larger screens without horizontal overflow.
- **Full RTL Arabic Support:** First-class right-to-left (`dir="rtl"`) layout support across all screens, navigation, icons, typography, and spacing (prefer CSS logical properties such as `margin-inline`, `padding-inline`, `inset-inline`).
- **Touch Accessibility:** All interactive elements (buttons, links, list rows, inputs, toggles) must meet a minimum `44px × 44px` touch target size.
- **Theming:** Support both Dark and Light modes consistently across every screen, component, and native status/navigation bar integration.
- **All 5 UI States:** Every data-driven view or async flow must implement all 5 states:
  1. **Loading** (skeleton or spinner feedback)
  2. **Empty** (clear guidance and primary action when no data exists)
  3. **Error with Retry** (clear user-facing message and working retry action)
  4. **Success Toast** (non-blocking confirmation feedback after mutations)
  5. **Populated** (normal rendered content)

## 2. Offline-First Architecture

- **Offline-first by default:** The application must work reliably without network connectivity and treat local persistence as the primary source of truth.
- **Approved Local Storage Layers:** Use `IndexedDB`, `@capacitor/preferences`, or `@capacitor-community/sqlite` depending on data volume and relational needs. Do not rely on ephemeral in-memory state or `localStorage` for critical app data.

## 3. Pinned Android APK Build Matrix (Capacitor ONLY)

- **Capacitor ONLY — No TWA Wrappers:** Build standalone Android APKs strictly with Capacitor. Do not introduce Trusted Web Activity (TWA) wrappers or Bubblewrap.
- **Pinned Toolchain Versions:**
  - **Node.js:** `20` (LTS)
  - **Java JDK:** `17` (Temurin)
  - **Gradle:** `8.7`
  - **Android SDK:** `compileSdk 35`, `targetSdk 35`, `minSdk 24`
- **Approved Capacitor Plugins:** Use ONLY official `@capacitor/*` or `@capacitor-community/*` plugins. Do not add unmaintained or third-party native Cordova/Capacitor plugins without explicit architectural approval.
- **Required Bundler & Capacitor Config:**
  - Always enforce `base: "./"` in `vite.config.js` (or `vite.config.ts`) so relative asset paths resolve inside the Capacitor WebView.
  - Always enforce `webDir: "dist"` in `capacitor.config.json` (or `capacitor.config.ts`).
- **Android 13 / 14 / 15 Permissions:**
  - Follow modern Android 13/14/15 scoped permission models (`READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `POST_NOTIFICATIONS`, etc.).
  - Never declare legacy storage permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`) without `android:maxSdkVersion="32"`.

## 4. Strict Code Quality & Security

- **Zero Placeholders:** Zero `// TODO`, `// FIXME`, stub functions, or placeholder logic may be committed.
- **No Regressions:** Never break existing working features when editing or refactoring. Verify affected flows before finishing.
- **Zero Committed Secrets or Signing Keys:** Never commit API keys, secrets, `.env`, `.env.*`, `.keystore`, or `.jks` files to version control.

## 5. Workflow Discipline

Use the installed core skills in `.agents/skills/` for consistent engineering workflows:

- `/implement` — Execute tickets and planned features end-to-end.
- `/diagnosing-bugs` — Perform disciplined root-cause diagnosis before fixing bugs.
- `/code-review` — Review changes thoroughly for correctness, security, and invariant compliance before pushing.
- `/handoff` — Produce a clean handoff summary whenever conversation context gets heavy.
