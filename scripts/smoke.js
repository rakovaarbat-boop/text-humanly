'use strict';

/**
 * Smoke-тест полного сценария через реальный HTTP API.
 * Запуск: node scripts/smoke.js [baseUrl]
 */

const BASE = process.argv[2] || 'http://localhost:3000';
const TEXT = `Уважаемые пациенты!

В рамках нашего медицинского центра осуществляется проведение комплексного ультразвукового исследования. В настоящее время стоимость обследования составляет 2 400 ₽, при записи до 30.11.2026 действует скидка 20%.

Необходимо отметить, что приём ведёт Тетерников Александр Владимирович — кандидат медицинских наук. Консультация является бесплатной при проведении УЗИ в день визита.

Запись по телефону +7 (863) 33-33-966 или на сайте https://zdorovie-nazii.ru/.`;

const jar = new Map();

function cookieHeader() {
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
}

function storeCookies(response) {
  const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  for (const item of raw) {
    const [pair] = item.split(';');
    const index = pair.indexOf('=');
    if (index === -1) continue;
    jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
}

async function api(path, { method = 'GET', body, binary = false } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(jar.size ? { Cookie: cookieHeader() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  storeCookies(response);

  if (binary) {
    return { response, buffer: Buffer.from(await response.arrayBuffer()) };
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `HTTP ${response.status}`);
    error.code = payload?.error?.code;
    error.details = payload?.error?.details;
    throw error;
  }
  return payload;
}

const step = (name) => console.log(`\n▸ ${name}`);
const ok = (message) => console.log(`  ✓ ${message}`);
const fail = (message) => console.log(`  ✗ ${message}`);

async function main() {
  let failures = 0;
  const check = (condition, message) => {
    if (condition) ok(message);
    else {
      failures += 1;
      fail(message);
    }
  };

  step('Health');
  const health = await api('/api/health');
  check(health.textru === true, `Text.ru ключ: ${health.textru}`);
  check(health.missing.length === 0, `нет недостающих переменных: ${health.missing.join(', ') || '—'}`);
  check(Boolean(health.llm), `провайдер LLM: ${health.llm}`);

  step('Сессия гостя');
  const session = await api('/api/me');
  check(session.role === 'guest', `роль: ${session.role}`);
  check(session.limit.total === 3, `лимит гостя: ${session.limit.total}`);

  step('Стили');
  const { styles } = await api('/api/meta/styles');
  check(styles.length === 5, `стилей: ${styles.length}`);

  step('Создание документа');
  const { document } = await api('/api/documents', {
    method: 'POST',
    body: {
      text: TEXT,
      seoKeys: ['узи ростов', 'скидка на узи', 'прием врача'],
      title: 'Smoke: афиша УЗИ',
    },
  });
  check(document.charCount > 300, `знаков: ${document.charCount}`);
  check(document.seoKeys.length === 3, `SEO-ключей: ${document.seoKeys.length}`);

  step('Генерация (rewrite)');
  const started = Date.now();
  const { job, limit } = await api(`/api/documents/${document.id}/rewrite`, {
    method: 'POST',
    body: { styleId: 'friendly', seoKeys: ['узи ростов', 'скидка на узи', 'прием врача'] },
  });
  check(job.status === 'queued' || job.status === 'running', `статус задачи: ${job.status}`);
  check(limit.used >= 1, `лимит после старта: ${limit.used}/${limit.total}`);

  let finished = job;
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const poll = await api(`/api/jobs/${job.id}`);
    finished = poll.job;
    if (finished.status === 'done' || finished.status === 'failed') break;
  }
  check(finished.status === 'done', `задача завершена: ${finished.status} за ${Date.now() - started} мс`);
  check(Boolean(finished.versionId), `versionId: ${finished.versionId}`);

  step('Версия, факты, SEO');
  const { version } = await api(`/api/versions/${finished.versionId}`);
  check(version.resultText.length > 100, `длина результата: ${version.resultText.length}`);
  check(/2 400|2400/.test(version.resultText), 'сумма 2 400 ₽ сохранена');
  check(version.resultText.includes('+7 (863) 33-33-966'), 'телефон сохранён');
  check(version.resultText.includes('https://zdorovie-nazii.ru/'), 'URL сохранён');
  check(version.resultText.includes('Тетерников'), 'имя сохранено');

  const { report } = await api(`/api/versions/${finished.versionId}/facts`);
  check(report.total > 0, `сущностей проверено: ${report.total}`);
  check(report.status === 'ok', `статус фактов: ${report.status} (${report.found}/${report.total})`);

  check(Boolean(version.seoReport), `SEO-отчёт: ${version.seoReport?.used}/${version.seoReport?.total}`);

  step('История версий');
  const history = await api(`/api/documents/${document.id}/versions`);
  check(history.versions.length === 1, `версий: ${history.versions.length}`);

  step('Экспорт .docx');
  const docx = await api(`/api/versions/${finished.versionId}/export?format=docx`, { binary: true });
  const isZip = docx.buffer.subarray(0, 2).toString() === 'PK';
  check(isZip, `docx — валидный ZIP, размер ${docx.buffer.length} байт`);

  const txt = await api(`/api/versions/${finished.versionId}/export?format=txt`, { binary: true });
  check(txt.buffer.toString('utf8').includes('Тетерников'), 'экспорт .txt содержит имя');

  step('Проверка уникальности через Text.ru (реальный API)');
  const uniqStarted = Date.now();
  try {
    const { uniqueness } = await api(`/api/versions/${finished.versionId}/uniqueness`, {
      method: 'POST',
    });
    check(
      typeof uniqueness.percent === 'number' && uniqueness.percent >= 0 && uniqueness.percent <= 100,
      `уникальность: ${uniqueness.percent}% (${Math.round((Date.now() - uniqStarted) / 1000)} с)`
    );
    check(Array.isArray(uniqueness.sources), `источников: ${uniqueness.sources.length}`);
  } catch (error) {
    check(false, `Text.ru: ${error.code} — ${error.message}`);
  }

  step('Сохранение правки');
  const patched = await api(`/api/versions/${finished.versionId}`, {
    method: 'PATCH',
    body: { resultText: `${version.resultText}\n\nПравка редактора.` },
  });
  check(patched.version.resultText.includes('Правка редактора'), 'правка сохранена');

  step('Лимит гостя');
  const second = await api(`/api/documents/${document.id}/rewrite`, {
    method: 'POST',
    body: { styleId: 'business' },
  });
  let secondJob = second.job;
  for (let i = 0; i < 60; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const poll = await api(`/api/jobs/${secondJob.id}`);
    secondJob = poll.job;
    if (secondJob.status === 'done' || secondJob.status === 'failed') break;
  }
  check(secondJob.status === 'done', 'вторая генерация выполнена');

  let limitHit = false;
  for (let i = 0; i < 3; i += 1) {
    try {
      await api(`/api/documents/${document.id}/rewrite`, {
        method: 'POST',
        body: { styleId: 'expert' },
      });
    } catch (error) {
      if (error.code === 'LIMIT_EXCEEDED') {
        limitHit = true;
        break;
      }
    }
  }
  check(limitHit, 'третья генерация сверх лимита гостя отклонена (429)');

  step('Консоль администратора');
  const ops = await api('/api/admin/operations');
  check(ops.operations.length >= 2, `операций в журнале: ${ops.operations.length}`);

  step('Статика фронтенда');
  const page = await fetch(`${BASE}/`);
  const html = await page.text();
  check(page.ok && html.includes('root'), 'index.html отдаётся');

  console.log(`\n${failures === 0 ? 'ВСЁ ЗЕЛЁНОЕ' : `ПРОВАЛОВ: ${failures}`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('\nSmoke-тест упал:', error.message);
  process.exit(1);
});
