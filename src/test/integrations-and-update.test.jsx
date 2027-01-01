import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeIntegrationsConfig,
  readCachedIntegrations,
  resetIntegrationsMemoryCache,
  writeCachedIntegrations,
} from '../services/integrationsConfig';

describe('Seamless In-Place APK Updates & Centralized settings/integrations Persistence', () => {
  beforeEach(() => {
    resetIntegrationsMemoryCache();
    localStorage.clear();
  });

  it('normalizes and caches integration keys in local storage/preferences across restarts', async () => {
    const normalized = normalizeIntegrationsConfig({
      botToken: '  tg-token-123  ',
      chatId: '  998877  ',
      appId: '  os-app-uuid  ',
      restApiKey: '  os_v2_key_abc  ',
      appsScriptWebhook: '  https://script.google.com/macros/s/abc/exec  ',
      telegramEnabled: true,
      oneSignalEnabled: false,
      sheetsBackupEnabled: true,
    });

    expect(normalized).toEqual({
      telegramBotToken: 'tg-token-123',
      telegramChatId: '998877',
      oneSignalAppId: 'os-app-uuid',
      oneSignalRestKey: 'os_v2_key_abc',
      googleSheetsWebhookUrl: 'https://script.google.com/macros/s/abc/exec',
      telegramEnabled: true,
      oneSignalEnabled: false,
      sheetsBackupEnabled: true,
    });

    await writeCachedIntegrations(normalized);
    resetIntegrationsMemoryCache();

    const restored = await readCachedIntegrations();
    expect(restored).toEqual(normalized);
  });

  it('verifies android/app/build.gradle keeps applicationId, auto-increments versionCode, bumps versionName, and configures release signing', () => {
    const root = process.cwd();
    const buildGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');

    expect(buildGradle).toContain('applicationId "com.fouadelwaer.superette"');
    expect(buildGradle).toContain('System.getenv("GITHUB_RUN_NUMBER")?.toInteger() ?: 2');
    expect(buildGradle).toContain('versionName "1.1.0"');
    expect(buildGradle).toContain('KEYSTORE_FILE');
    expect(buildGradle).toContain('KEYSTORE_PASSWORD');
    expect(buildGradle).toContain('KEY_ALIAS');
    expect(buildGradle).toContain('KEY_PASSWORD');
    expect(buildGradle).toContain('signingConfig signingConfigs.debug');
  });

  it('verifies build-apk.yml supports KEYSTORE_BASE64 signed release with trap cleanup and debug fallback, and firestore.rules secures settings/integrations', () => {
    const root = process.cwd();
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain('KEYSTORE_BASE64');
    expect(workflow).toContain("trap 'rm -f \"${KEYSTORE_FILE}\"' EXIT INT TERM");
    expect(workflow).toContain('./gradlew assembleRelease --no-daemon');
    expect(workflow).toContain('./gradlew assembleDebug --no-daemon');

    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /settings/integrations');
    expect(rules).toContain('allow get: if isActiveMember();');
  });
});
