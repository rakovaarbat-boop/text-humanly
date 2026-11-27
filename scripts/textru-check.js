'use strict';

/**
 * Диагностика Text.ru: делает реальный POST /post и печатает
 * только код ответа и описание ошибки. Ключ не выводится.
 */

const path = require('node:path');
const { loadConfig } = require('../server/lib/config.js');

async function main() {
  const config = loadConfig();
  if (!config.textRuApiKey) {
    console.log('TEXT_RU_API_KEY не задан');
    process.exit(1);
  }

  const body = new URLSearchParams({
    userkey: config.textRuApiKey,
    text:
      'Проверка интеграции с сервисом Text.ru. Этот текст достаточно длинный, чтобы пройти минимальный порог в сто символов: сервис отклоняет короткие запросы и возвращает отдельный код ошибки. Дополнительное предложение для надёжности.',
    format: 'json',
  });

  const response = await fetch(`${config.textRuBaseUrl}/post`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const raw = await response.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }

  console.log('HTTP', response.status);
  console.log('code:', payload?.code ?? '—');
  console.log('error_code:', payload?.error_code ?? '—');
  console.log('error_desc:', payload?.error_desc ?? '—');
  console.log('text_uid:', payload?.text_uid ?? '—');
  console.log('shard:', payload?.shard ?? '—');
  console.log('keys:', Object.keys(payload || {}).join(', ') || '—');
}

main().catch((error) => {
  console.error('Ошибка запроса:', error.message);
  process.exit(1);
});
