'use strict';

const { HttpError } = require('../lib/validate.js');

const MESSAGES = {
  NO_KEY: 'Ключ Text.ru не настроен. Добавьте TEXT_RU_API_KEY в .env',
  BAD_KEY: 'Ключ Text.ru недействителен. Проверьте TEXT_RU_API_KEY',
  NO_BALANCE: 'Не хватает символов на балансе Text.ru. Пополните баланс',
  TIMEOUT: 'Text.ru не вернул результат за 50 секунд. Попробуйте позже',
  NETWORK: 'Не удалось связаться с Text.ru. Проверьте интернет',
};

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new HttpError(499, 'CANCELLED', 'Проверка отменена'));
      },
      { once: true }
    );
  });

function mapApiCode(code, description) {
  // Text.ru использует поле error_code. Код 102 из документации
  // исторически соответствовал нехватке символов, сейчас API отдаёт 142.
  if (code === 101) return new HttpError(400, 'TEXT_RU_101', MESSAGES.BAD_KEY, { code });
  if (code === 102 || code === 142) {
    return new HttpError(400, 'TEXT_RU_102', MESSAGES.NO_BALANCE, { code });
  }
  const suffix = description ? `: ${description}` : '';
  return new HttpError(502, 'TEXT_RU_API', `Text.ru вернул ошибку${suffix}`, { code });
}

/** Достаёт код ошибки из ответа Text.ru (поле code или error_code). */
function errorCodeOf(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const code = payload.error_code ?? payload.code;
  if (code === undefined || code === null || code === '') return null;
  const parsed = Number(code);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Text.ru отдаёт result то массивом, то строкой с JSON. */
function parseSources(result) {
  let list = result;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((item) => ({
      url: String(item.url || item.link || '').trim(),
      similarityPercent: Number.parseFloat(item.unique ?? item.percent ?? 0) || 0,
    }))
    .filter((item) => item.url);
}

function createUniquenessService(config, logger) {
  const base = config.textRuBaseUrl.replace(/\/$/, '');

  async function callApi(path, init) {
    try {
      const response = await fetch(`${base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(20000),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new HttpError(
          502,
          'TEXT_RU_HTTP',
          `Text.ru вернул ошибку: HTTP ${response.status}`,
          { status: response.status }
        );
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new HttpError(502, 'TEXT_RU_BAD_RESPONSE', 'Text.ru вернул некорректный ответ');
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      logger.warn('text.ru request failed', { path, reason: error.message });
      throw new HttpError(502, 'TEXT_RU_NETWORK', MESSAGES.NETWORK);
    }
  }

  return {
    configured: Boolean(config.textRuApiKey),

    /**
     * Полный цикл: POST /post → polling /get → разбор источников.
     * Возвращает { uniquenessPercent, sources, checkedAt, textUid }.
     */
    async checkUniqueness(text, { signal } = {}) {
      if (!config.textRuApiKey) {
        throw new HttpError(400, 'TEXT_RU_NO_KEY', MESSAGES.NO_KEY);
      }

      const trimmed = String(text || '').trim();
      if (!trimmed) {
        throw new HttpError(400, 'VALIDATION', 'Нечего проверять: текст пустой');
      }
      if (trimmed.length > config.maxTextChars) {
        throw new HttpError(
          400,
          'VALIDATION',
          `Текст длиннее ${config.maxTextChars} знаков — проверка невозможна`
        );
      }

      const body = new URLSearchParams({
        userkey: config.textRuApiKey,
        text: trimmed,
        format: 'json',
      });

      const started = await callApi('/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });

      if (!started.text_uid) {
        throw mapApiCode(
          errorCodeOf(started),
          started.error_desc || started.message
        );
      }

      const textUid = String(started.text_uid);
      const shard = started.shard ?? '0';
      const query = new URLSearchParams({
        userkey: config.textRuApiKey,
        text_uid: textUid,
        shard: String(shard),
        format: 'json',
      });

      for (let attempt = 1; attempt <= config.textRuMaxAttempts; attempt += 1) {
        if (signal?.aborted) throw new HttpError(499, 'CANCELLED', 'Проверка отменена');

        const status = await callApi(`/get?${query.toString()}`, { method: 'GET' });

        if (status.status === 'done') {
          const sources = parseSources(status.result);
          const sum = sources.reduce((acc, item) => acc + item.similarityPercent, 0);
          const uniquenessPercent =
            Math.round(Math.min(100, Math.max(0, 100 - sum)) * 10) / 10;

          logger.info('text.ru done', {
            textUid,
            attempts: attempt,
            sources: sources.length,
            uniquenessPercent,
          });

          return {
            uniquenessPercent,
            sources,
            textUid,
            checkedAt: new Date().toISOString(),
          };
        }

        const statusCode = errorCodeOf(status);
        if (statusCode && statusCode !== 1 && statusCode !== 2) {
          throw mapApiCode(statusCode, status.error_desc || status.message);
        }

        if (attempt < config.textRuMaxAttempts) {
          await sleep(config.textRuPollIntervalMs, signal);
        }
      }

      throw new HttpError(504, 'TEXT_RU_TIMEOUT', MESSAGES.TIMEOUT, {
        attempts: config.textRuMaxAttempts,
      });
    },
  };
}

module.exports = { createUniquenessService, MESSAGES };
