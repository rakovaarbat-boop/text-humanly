'use strict';

const { HttpError, notFound, badRequest, str, seoKeys: vSeo } = require('../lib/validate.js');
const { extractText } = require('../parsers/index.js');
const { readMultipart } = require('../http/multipart.js');

module.exports = (router, ctx) => {
  const { db, config, services } = ctx;
  const { authService, usageService, rewriteService } = services;

  const ownerOf = (ctxReq) => ({
    userId: ctxReq.user ? ctxReq.user.id : null,
    guestId: ctxReq.guestId,
  });

  const findDocument = (id, owner) => {
    const row = db
      .prepare('SELECT * FROM documents WHERE id = ?')
      .get(Number(id));
    if (!row) throw notFound('Документ не найден');
    const mine = (row.user_id && row.user_id === owner.userId)
      || (row.guest_session_id && row.guest_session_id === owner.guestId);
    if (!mine) throw notFound('Документ не найден');
    return row;
  };

  const documentDto = (row) => ({
    id: row.id,
    title: row.title,
    sourceText: row.source_text,
    sourceFormat: row.source_format,
    charCount: row.char_count,
    seoKeys: row.seo_keys ? JSON.parse(row.seo_keys) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

  router.post('/api/documents', async ({ req, res, user, body }) => {
    const guestId = authService.ensureGuest(req, res);
    const owner = { userId: user ? user.id : null, guestId };
    const contentType = String(req.headers['content-type'] || '');
    const maxBytes = config.maxUploadBytes + 256 * 1024;

    let text = '';
    let format = 'paste';
    let title = '';
    let keys = [];

    if (contentType.startsWith('multipart/form-data')) {
      const { fields, files } = await readMultipart(req, maxBytes);
      keys = vSeo(fields.seoKeys || fields.seo_keys || '');
      title = (fields.title || '').trim();

      if (files.length) {
        const file = files[0];
        if (file.buffer.length > config.maxUploadBytes) {
          throw new HttpError(413, 'FILE_TOO_LARGE', `Файл больше ${config.maxUploadMb} МБ`);
        }
        const parsed = extractText(file.filename, file.buffer);
        text = parsed.text;
        format = parsed.format;
        if (!title) title = file.filename.replace(/\.[^.]+$/, '');
      } else if (fields.text) {
        text = fields.text;
      }
    } else {
      text = body.text ?? '';
      keys = vSeo(body.seoKeys);
      title = (body.title || '').trim();
      format = 'paste';
    }

    text = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!text) throw badRequest('EMPTY_TEXT', 'Вставьте текст или загрузите файл');
    if (text.length > config.maxTextChars) {
      throw badRequest(
        'TEXT_TOO_LONG',
        `Текст длиннее ${config.maxTextChars} знаков — сократите или разбейте на части`
      );
    }

    if (!title) {
      title = text.split('\n')[0].slice(0, 80).trim() || 'Без названия';
    }

    const info = db
      .prepare(
        `INSERT INTO documents (user_id, guest_session_id, title, source_text, source_format, char_count, seo_keys)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        owner.userId,
        owner.userId ? null : guestId,
        str(title, { name: 'название', min: 1, max: 200 }),
        text,
        format,
        text.length,
        keys.length ? JSON.stringify(keys) : null
      );

    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(info.lastInsertRowid));
    return { document: documentDto(row) };
  });

  router.get('/api/documents', async ({ req, res, user }) => {
    const guestId = authService.ensureGuest(req, res);
    const owner = { userId: user ? user.id : null, guestId };
    const rows = owner.userId
      ? db.prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100').all(owner.userId)
      : db
          .prepare('SELECT * FROM documents WHERE guest_session_id = ? ORDER BY updated_at DESC LIMIT 100')
          .all(owner.guestId);

    return { documents: rows.map(documentDto) };
  });

  router.get('/api/documents/:id', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findDocument(params.id, { userId: user ? user.id : null, guestId });
    return { document: documentDto(row) };
  });

  router.delete('/api/documents/:id', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const row = findDocument(params.id, { userId: user ? user.id : null, guestId });
    db.prepare('DELETE FROM documents WHERE id = ?').run(row.id);
    return { deleted: true, id: row.id };
  });

  router.delete('/api/documents', async ({ req, res, user }) => {
    const guestId = authService.ensureGuest(req, res);
    const result = user
      ? db.prepare('DELETE FROM documents WHERE user_id = ?').run(user.id)
      : db.prepare('DELETE FROM documents WHERE guest_session_id = ?').run(guestId);
    return { deleted: Number(result.changes) || 0 };
  });

  router.post('/api/documents/:id/rewrite', async ({ req, res, user, params, body }) => {
    const guestId = authService.ensureGuest(req, res);
    const owner = { userId: user ? user.id : null, guestId };
    const document = findDocument(params.id, owner);

    const styleId = str(body.styleId, { name: 'стиль', min: 2, max: 40 });
    const mode = body.mode === 'proofread' ? 'proofread' : 'rewrite';
    const keys = vSeo(body.seoKeys);

    const sessionKey = user ? `user:${user.id}` : `guest:${guestId}`;
    const limit = usageService.limitFor(user);

    // Списываем генерацию до старта задачи, чтобы лимит нельзя было обойти параллельными запросами.
    const usage = usageService.consume(sessionKey, limit);

    const job = rewriteService.start({
      document,
      owner,
      styleId,
      mode,
      seoKeys: keys,
    });

    return { job, limit: usage };
  });

  router.get('/api/jobs/:id', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const job = rewriteService.get(params.id, { userId: user ? user.id : null, guestId });
    return { job };
  });

  router.post('/api/jobs/:id/cancel', async ({ req, res, user, params }) => {
    const guestId = authService.ensureGuest(req, res);
    const result = rewriteService.cancel(params.id, { userId: user ? user.id : null, guestId });
    return result;
  });
};
