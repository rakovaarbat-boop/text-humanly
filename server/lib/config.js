'use strict';

const path = require('node:path');
const { loadEnv } = require('./env.js');

const ROOT = path.resolve(__dirname, '..', '..');

const ENV_FILES = [
  path.join(ROOT, '.env'),
  path.join(ROOT, '..', '.env'),
];

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Переменная ${name} должна быть положительным числом, получено: ${raw}`);
  }
  return value;
}

function bool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Переменная ${name} должна быть числом, получено: ${raw}`);
  }
  return value;
}

/**
 * Единая точка чтения окружения. Вызывается один раз при старте.
 */
function loadConfig() {
  const loadedFiles = loadEnv(ENV_FILES);

  const config = {
    env: process.env.NODE_ENV || 'development',
    port: int('PORT', 3000),
    publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:3000',

    dataDir: process.env.DATA_DIR || path.join(ROOT, 'server', 'data'),
    dbFile: process.env.DB_FILE || 'app.sqlite',

    jwtSecret: process.env.JWT_SECRET || '',
    jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || '',
    accessTtlSeconds: int('ACCESS_TOKEN_TTL_SECONDS', 900),
    refreshTtlDays: int('REFRESH_TOKEN_TTL_DAYS', 30),

    guestDailyLimit: int('GUEST_DAILY_LIMIT', 3),
    // Дневной лимит базового тарифа. Старое имя USER_DAILY_LIMIT
    // поддерживаем как fallback, чтобы не ломать существующие .env.
    defaultUserLimit: int('DEFAULT_USER_LIMIT', int('USER_DAILY_LIMIT', 5)),
    proDailyLimit: int('PRO_DAILY_LIMIT', 100),
    proPriceRub: num('PRO_PRICE_RUB', 490),
    proDurationDays: int('PRO_DURATION_DAYS', 30),

    /**
     * Демо-активация Pro без оплаты. В production по умолчанию выключена,
     * чтобы тариф нельзя было получить бесплатно. Для приёмки на стенде
     * можно явно включить: DEMO_BILLING=true.
     */
    demoBilling: bool('DEMO_BILLING', (process.env.NODE_ENV || 'development') !== 'production'),

    /**
     * Secure-флаг для cookie. На Render сервис работает по HTTPS, поэтому
     * в production включён. Для локальной проверки production-сборки
     * по http можно выставить COOKIE_SECURE=false.
     */
    cookieSecure: bool('COOKIE_SECURE', (process.env.NODE_ENV || 'development') === 'production'),

    /** Адреса электронной почты, которым выдаётся роль admin (админка закрыта в production). */
    adminEmails: String(process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),

    maxUploadMb: int('MAX_UPLOAD_MB', 5),
    maxTextChars: int('MAX_TEXT_CHARS', 50000),
    rewriteTimeoutMs: int('REWRITE_TIMEOUT_MS', 60000),

    llmProvider: (process.env.LLM_PROVIDER || '').toLowerCase(),
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    gigaChatCredentials:
      process.env.GIGACHAT_CREDENTIALS || process.env.GIGACHAT_API_KEY || '',
    gigaChatScope: process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS',
    gigaChatOauthUrl:
      process.env.GIGACHAT_OAUTH_URL || 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
    gigaChatBaseUrl:
      process.env.GIGACHAT_BASE_URL || 'https://gigachat.devices.sberbank.ru/api/v1',
    gigaChatModel: process.env.GIGACHAT_MODEL || 'GigaChat',
    gigaChatTemperature: num('GIGACHAT_TEMPERATURE', 0.4),
    gigaChatMaxTokens: int('GIGACHAT_MAX_TOKENS', 4096),
    gigaChatVerifySsl: bool('GIGACHAT_VERIFY_SSL', true),
    gigaChatCaFile: process.env.GIGACHAT_CA_FILE || '',

    textRuApiKey: process.env.TEXT_RU_API_KEY || '',
    textRuBaseUrl: process.env.TEXT_RU_BASE_URL || 'https://api.text.ru',
    textRuPollIntervalMs: int('TEXT_RU_POLL_INTERVAL_MS', 5000),
    textRuMaxAttempts: int('TEXT_RU_MAX_ATTEMPTS', 10),

    yandexWordstatKey:
      process.env.YANDEX_WORDSTAT_API_KEY || process.env.YANDEX_SEARCH_API_KEY || '',
    yandexWordstatFolderId:
      process.env.YANDEX_WORDSTAT_FOLDER_ID || process.env.YANDEX_FOLDER_ID || '',
    yandexWordstatBaseUrl:
      process.env.YANDEX_WORDSTAT_BASE_URL || 'https://searchapi.api.cloud.yandex.net',
    yandexWordstatRegion: process.env.YANDEX_WORDSTAT_REGION || '225',
    yandexWordstatTimeoutMs: int('YANDEX_WORDSTAT_TIMEOUT_MS', 25000),

    logLevel: process.env.LOG_LEVEL || 'info',

    loadedFiles,
  };

  config.maxUploadBytes = config.maxUploadMb * 1024 * 1024;
  // Совместимость: раньше лимит базового тарифа назывался userDailyLimit.
  config.userDailyLimit = config.defaultUserLimit;

  // Секреты с дефолтом только для разработки — в production обязательны.
  if (!config.jwtSecret) {
    config.jwtSecret = 'dev-access-secret-change-me';
    config.jwtSecretIsDefault = true;
  }
  if (!config.jwtRefreshSecret) {
    config.jwtRefreshSecret = 'dev-refresh-secret-change-me';
    config.jwtRefreshSecretIsDefault = true;
  }

  return config;
}

module.exports = { loadConfig, ROOT };
