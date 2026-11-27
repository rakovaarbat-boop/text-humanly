'use strict';

const { notFound, badRequest } = require('../lib/validate.js');
const { buildDocx } = require('../services/exportService.js');

module.exports = (router, ctx) => {
  const { db, config, services } = ctx;
  const { authService, uniquenessService } = services;

  const findVersion = (id, owner) => {
    const row = db
      .prepare(
        `SELECT v.*, d.user_id, d.guest_session_id, d.title
         FROM versions v JOIN documents d ON d.id = v.document_id
         WHERE v.id = ?`
      )
      .get(Number(id));
    if (!row) throw notFound('Версия не найдена');
    const mine = (row.user_id && row.user_id === owner.userId)
      || (row.guest_session_id && row.guest_session_id === owner.guestId);
    if (!mine) throw notFound('Версия не найдена');
    return row;
  };

  const versionDto = (row) => ({
    id: row.id,
    documentId: row.document_id,
    number: row.number,
    styleId: row.style_id,
    resultText: row.result_text,
    model: row.model,
    promptVersion: row.prompt_version,
    isCurrent: Boolean(row.is_current),
    seoKeys: row.seo_keys ? JSON.parse(row.seo_keys) : [],
    seoReport: row.seo_report ? JSON.parse(row.seo_report) : null,
    uniqueness: {
      percent: row.uniqueness_percent,
      status: row.uniqueness_status,
      provider: row.uniqueness_provider,
      checkedAt: row.uniqueness_checked_at,
    },
    createdAt: row.created_at,
  });

  router.get('/api/documents/:id/versions', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const owner = { userId: user ? user.id : null, guestId };

    const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(params.id));
    if (!document) throw notFound('Документ не найден');
    const mine = (document.user_id && document.user_id === owner.userId)
      || (document.guest_session_id && document.guest_session_id === owner.guestId);
    if (!mine) throw notFound('Документ не найден');

    const rows = db
      .prepare('SELECT * FROM versions WHERE document_id = ? ORDER BY number DESC')
      .all(document.id);

    return {
      document: {
        id: document.id,
        title: document.title,
        sourceText: document.source_text,
        charCount: document.char_count,
        seoKeys: document.seo_keys ? JSON.parse(document.seo_keys) : [],
      },
      versions: rows.map(versionDto),
    };
  });

  router.get('/api/versions/:id', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });
    return { version: versionDto(row) };
  });

  router.patch('/api/versions/:id', async ({ req, res, user, params, body }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });

    if (typeof body.resultText !== 'string') {
      throw badRequest('VALIDATION', 'Поле resultText обязательно');
    }
    const text = body.resultText.replace(/\r\n/g, '\n');
    if (text.length > config.maxTextChars * 2) {
      throw badRequest('VALIDATION', 'Текст слишком длинный');
    }

    db.prepare('UPDATE versions SET result_text = ? WHERE id = ?').run(text, row.id);
    db.prepare("UPDATE documents SET updated_at = datetime('now') WHERE id = ?").run(row.document_id);

    return { version: versionDto(findVersion(row.id, { userId: user ? user.id : null, guestId })) };
  });

  router.post('/api/versions/:id/rollback', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const owner = { userId: user ? user.id : null, guestId };
    const row = findVersion(params.id, owner);

    db.prepare('UPDATE versions SET is_current = 0 WHERE document_id = ?').run(row.document_id);
    db.prepare('UPDATE versions SET is_current = 1 WHERE id = ?').run(row.id);

    return { version: versionDto(findVersion(row.id, owner)) };
  });

  router.get('/api/versions/:id/facts', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });

    const report = db
      .prepare('SELECT * FROM fact_check_reports WHERE version_id = ? ORDER BY id DESC LIMIT 1')
      .get(row.id);

    if (!report) {
      return { report: { status: 'ok', coverage: 100, found: 0, total: 0, entities: [] } };
    }

    const found = JSON.parse(report.entities_found || '[]');
    const missing = JSON.parse(report.entities_missing || '[]');
    const entities = [...found, ...missing].map((item) => ({
      type: item.type,
      value: item.value,
      key: item.key,
      present: found.some((entry) => entry.key === item.key),
    }));

    return {
      report: {
        status: report.status,
        coverage:
          entities.length === 0
            ? 100
            : Math.round((found.length / entities.length) * 100),
        found: found.length,
        total: entities.length,
        entities,
        checkedAt: report.checked_at,
      },
    };
  });

  /* ---------- Text.ru: реальная проверка ---------- */

  router.post('/api/versions/:id/uniqueness', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });

    const checkInfo = db
      .prepare(
        `INSERT INTO uniqueness_checks (version_id, provider, status, started_at)
         VALUES (?, 'textru', 'pending', datetime('now'))`
      )
      .run(row.id);
    const checkId = Number(checkInfo.lastInsertRowid);

    try {
      const result = await uniquenessService.checkUniqueness(row.result_text);

      db.prepare(
        `UPDATE uniqueness_checks
         SET status = 'done', text_uid = ?, finished_at = datetime('now')
         WHERE id = ?`
      ).run(result.textUid, checkId);

      db.prepare(
        `UPDATE versions
         SET uniqueness_percent = ?, uniqueness_status = 'done',
             uniqueness_provider = 'textru', uniqueness_checked_at = ?
         WHERE id = ?`
      ).run(result.uniquenessPercent, result.checkedAt, row.id);

      db.prepare('DELETE FROM uniqueness_sources WHERE version_id = ?').run(row.id);
      const insertSource = db.prepare(
        'INSERT INTO uniqueness_sources (version_id, url, similarity_percent) VALUES (?, ?, ?)'
      );
      for (const source of result.sources) {
        insertSource.run(row.id, source.url, source.similarityPercent);
      }

      return {
        uniqueness: {
          percent: result.uniquenessPercent,
          sources: result.sources,
          checkedAt: result.checkedAt,
          provider: 'textru',
        },
      };
    } catch (error) {
      db.prepare(
        `UPDATE uniqueness_checks
         SET status = 'error', error_code = ?, error_message = ?, finished_at = datetime('now')
         WHERE id = ?`
      ).run(error.code || 'UNKNOWN', error.message, checkId);

      db.prepare(
        "UPDATE versions SET uniqueness_status = 'error' WHERE id = ?"
      ).run(row.id);

      throw error;
    }
  });

  router.get('/api/versions/:id/uniqueness', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });

    const sources = db
      .prepare('SELECT url, similarity_percent FROM uniqueness_sources WHERE version_id = ? ORDER BY similarity_percent DESC')
      .all(row.id);

    return {
      uniqueness: {
        percent: row.uniqueness_percent,
        status: row.uniqueness_status,
        provider: row.uniqueness_provider,
        checkedAt: row.uniqueness_checked_at,
        sources: sources.map((item) => ({
          url: item.url,
          similarityPercent: item.similarity_percent,
        })),
      },
    };
  });

  /* ---------- Экспорт ---------- */

  router.get('/api/versions/:id/export', async ({ req, res, user, params, query }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findVersion(params.id, { userId: user ? user.id : null, guestId });
    const format = String(query.format || 'docx').toLowerCase();
    const baseName = `tekst-${row.document_id}-v${row.number}`;

    if (format === 'txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.txt"`);
      res.end(row.result_text);
      return { handled: true };
    }

    if (format === 'md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.md"`);
      res.end(row.result_text);
      return { handled: true };
    }

    if (format !== 'docx') {
      throw badRequest('BAD_FORMAT', 'Поддерживаются форматы docx, txt и md');
    }

    const buffer = buildDocx(row.result_text);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${baseName}.docx"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
    return { handled: true };
  });
};
