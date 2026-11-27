'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');

const { buildPrompt, stripMarkdown, PROMPT_VERSION } = require('./prompt.js');

/**
 * Реальная интеграция с GigaChat (Sber).
 *
 * 1. OAuth: POST /api/v2/oauth
 *    Authorization: Basic <Authorization key из личного кабинета>
 *    RqUID: <uuid>, Content-Type: application/x-www-form-urlencoded
 *    body: scope=GIGACHAT_API_PERS
 * 2. Чат: POST /api/v1/chat/completions
 *    Authorization: Bearer <access_token>
 *
 * Сертификат НУЦ Минцифры не входит в стандартный бандл Node,
 * поэтому корневой CA подключается из certs/russian_trusted_root_ca.pem.
 */

const CERT_PATH = path.join(__dirname, 'certs', 'russian_trusted_root_ca.pem');

function normalizeCredentials(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  // Разрешаем и готовый base64 Authorization key, и пару client_id:client_secret.
  if (value.includes(':')) {
    return Buffer.from(value, 'utf8').toString('base64');
  }
  return value;
}

function createHttpAgent(config) {
  const options = { keepAlive: true, maxSockets: 4 };

  if (!config.gigaChatVerifySsl) {
    options.rejectUnauthorized = false;
    return new https.Agent(options);
  }

  const caFile = config.gigaChatCaFile || CERT_PATH;
  try {
    if (fs.existsSync(caFile)) {
      options.ca = fs.readFileSync(caFile);
    }
  } catch {
    // Если сертификат не прочитался, остаёмся на системных корнях.
  }

  return new https.Agent(options);
}

function requestJson(url, { method = 'GET', headers = {}, body, signal, agent, timeoutMs = 30000 }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error('Запрос отменён');
      error.code = 'ABORTED';
      reject(error);
      return;
    }

    const target = new URL(url);
    const payload = body === undefined ? null : Buffer.from(body, 'utf8');

    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method,
        agent,
        headers: {
          ...headers,
          ...(payload ? { 'Content-Length': payload.length } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = raw ? JSON.parse(raw) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, json, raw });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      const error = new Error(`GigaChat не ответил за ${Math.round(timeoutMs / 1000)} с`);
      error.code = 'ETIMEDOUT';
      req.destroy(error);
    });

    req.on('error', reject);

    const onAbort = () => {
      const error = new Error('Запрос отменён');
      error.code = 'ABORTED';
      req.destroy(error);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('close', () => signal?.removeEventListener('abort', onAbort));

    if (payload) req.write(payload);
    req.end();
  });
}

function createGigaChatProvider(config, logger) {
  const credentials = normalizeCredentials(config.gigaChatCredentials);
  const agent = createHttpAgent(config);

  const oauthUrl = config.gigaChatOauthUrl;
  const apiBase = config.gigaChatBaseUrl.replace(/\/$/, '');

  let token = '';
  let expiresAt = 0;
  let pendingToken = null;

  async function fetchToken(signal) {
    const body = new URLSearchParams({ scope: config.gigaChatScope }).toString();
    const response = await requestJson(oauthUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        RqUID: crypto.randomUUID(),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
      signal,
      agent,
      timeoutMs: 20000,
    });

    if (response.status !== 200 || !response.json?.access_token) {
      const reason =
        response.json?.message || response.json?.error_description || response.json?.error || '';
      const error = new Error(`OAuth GigaChat: HTTP ${response.status}${reason ? ` — ${reason}` : ''}`);
      error.code = response.status === 401 || response.status === 403 ? 'LLM_AUTH' : 'LLM_OAUTH';
      throw error;
    }

    token = response.json.access_token;
    const expires = Number(response.json.expires_at);
    expiresAt = Number.isFinite(expires) && expires > 0 ? expires : Date.now() + 25 * 60 * 1000;

    logger?.info('gigachat token received', {
      scope: config.gigaChatScope,
      ttlMinutes: Math.max(1, Math.round((expiresAt - Date.now()) / 60000)),
    });

    return token;
  }

  async function getToken({ force = false, signal } = {}) {
    if (!force && token && Date.now() < expiresAt - 60000) return token;
    if (!pendingToken) {
      pendingToken = fetchToken(signal).finally(() => {
        pendingToken = null;
      });
    }
    return pendingToken;
  }

  async function chat({ system, user, signal, onProgress }) {
    const send = async (accessToken) =>
      requestJson(`${apiBase}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model: config.gigaChatModel,
          temperature: config.gigaChatTemperature,
          max_tokens: config.gigaChatMaxTokens,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal,
        agent,
        timeoutMs: Math.max(10000, config.rewriteTimeoutMs - 5000),
      });

    let accessToken = await getToken({ signal });
    onProgress?.({ percent: 15, processed: 0 });

    let response = await send(accessToken);

    // Токен мог истечь между запросами — обновляем один раз.
    if (response.status === 401) {
      token = '';
      accessToken = await getToken({ force: true, signal });
      response = await send(accessToken);
    }

    onProgress?.({ percent: 70, processed: 0 });

    if (response.status !== 200) {
      const reason =
        response.json?.message || response.json?.error?.message || response.json?.error || '';
      const error = new Error(`GigaChat: HTTP ${response.status}${reason ? ` — ${reason}` : ''}`);
      if (response.status === 401 || response.status === 403) error.code = 'LLM_AUTH';
      else if (response.status === 429) error.code = 'LLM_RATE_LIMIT';
      else error.code = 'LLM_ERROR';
      throw error;
    }

    const choice = response.json?.choices?.[0];
    const text = stripMarkdown(String(choice?.message?.content || '').trim());

    if (!text) {
      const error = new Error('GigaChat вернул пустой ответ');
      error.code = 'LLM_EMPTY';
      throw error;
    }

    if (choice?.finish_reason === 'length') {
      const error = new Error('Ответ модели обрезан по лимиту токенов');
      error.code = 'LLM_TRUNCATED';
      throw error;
    }

    onProgress?.({ percent: 100, processed: user.length });

    return {
      text,
      model: response.json?.model || config.gigaChatModel,
      usage: response.json?.usage || null,
    };
  }

  return {
    name: 'gigachat',
    configured: Boolean(credentials),
    async rewrite({ text, style, styleId, tone, seoKeys = [], mode = 'rewrite', signal, onProgress }) {
      if (!credentials) {
        const error = new Error('GIGACHAT_API_KEY не задан');
        error.code = 'LLM_NO_KEY';
        throw error;
      }

      const { system, user, promptVersion } = buildPrompt({
        text,
        style: style || { id: styleId },
        tone,
        seoKeys,
        mode,
      });

      const result = await chat({ system, user, signal, onProgress });

      logger?.info('gigachat rewrite done', {
        model: result.model,
        chars: text.length,
        seoKeys: seoKeys.length,
        promptTokens: result.usage?.prompt_tokens,
        completionTokens: result.usage?.completion_tokens,
      });

      return {
        text: result.text,
        model: result.model,
        promptVersion: promptVersion || PROMPT_VERSION,
        seoKeys,
      };
    },
  };
}

module.exports = { createGigaChatProvider };
