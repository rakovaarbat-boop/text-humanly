'use strict';

const { HttpError } = require('../lib/validate.js');

const MAX_JSON_BYTES = 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      resolve({});
      return;
    }

    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Слишком большой запрос'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new HttpError(400, 'BAD_JSON', 'Некорректный JSON в запросе'));
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res, status, payload, headers = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendError(res, error, logger, requestId) {
  const status = error instanceof HttpError ? error.status : 500;
  const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
  const message =
    error instanceof HttpError ? error.message : 'Внутренняя ошибка сервера';

  if (status >= 500) {
    logger.error('request failed', { requestId, code, status, reason: error.message });
  }

  if (res.headersSent) {
    res.end();
    return;
  }

  sendJson(res, status, {
    error: {
      code,
      message,
      ...(error.details ? { details: error.details } : {}),
    },
  });
}

module.exports = { readJson, sendJson, sendError };
