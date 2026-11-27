'use strict';

const crypto = require('node:crypto');
const { buildReport } = require('./factCheckService.js');
const { buildSeoReport } = require('./seoService.js');
const { stripSeoGlosses } = require('../providers/prompt.js');
const { HttpError, notFound } = require('../lib/validate.js');

function createRewriteService(db, config, providers, logger) {
  const activeJobs = new Map();

  const insertJob = db.prepare(
    `INSERT INTO generation_jobs
      (id, document_id, user_id, guest_session_id, style_id, mode, seo_keys, status, total, provider)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
  );
  const updateJob = db.prepare(
    `UPDATE generation_jobs
     SET status = ?, progress = ?, processed = ?, version_id = ?, error_code = ?,
         error_message = ?, finished_at = ?
     WHERE id = ?`
  );
  const updateProgress = db.prepare(
    'UPDATE generation_jobs SET status = ?, progress = ?, processed = ? WHERE id = ?'
  );
  const getJobRow = db.prepare('SELECT * FROM generation_jobs WHERE id = ?');
  const getStyle = db.prepare('SELECT * FROM styles WHERE id = ?');
  const nextVersionNumber = db.prepare(
    'SELECT COALESCE(MAX(number), 0) + 1 AS next FROM versions WHERE document_id = ?'
  );
  const clearCurrent = db.prepare('UPDATE versions SET is_current = 0 WHERE document_id = ?');
  const insertVersion = db.prepare(
    `INSERT INTO versions
      (document_id, number, style_id, seo_keys, seo_report, result_text, model, prompt_version,
       is_current, uniqueness_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending')`
  );
  const insertFacts = db.prepare(
    `INSERT INTO fact_check_reports (version_id, entities_found, entities_missing, status)
     VALUES (?, ?, ?, ?)`
  );

  function toDto(row) {
    return {
      id: row.id,
      documentId: row.document_id,
      status: row.status,
      progress: row.progress,
      processed: row.processed,
      total: row.total,
      versionId: row.version_id,
      errorCode: row.error_code,
      errorMessage: row.error_message,
      provider: row.provider,
      mode: row.mode,
      styleId: row.style_id,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  async function execute(jobId, document, owner, style, seoKeys, mode) {
    const provider = providers.resolve(providers.active);
    const controller = new AbortController();
    activeJobs.set(jobId, controller);

    const timeout = setTimeout(() => controller.abort(), config.rewriteTimeoutMs);
    let lastWrite = 0;

    try {
      updateProgress.run('running', 2, 0, jobId);

      const result = await provider.rewrite({
        text: document.source_text,
        style,
        styleId: style.id,
        seoKeys,
        mode,
        signal: controller.signal,
        onProgress: ({ percent, processed }) => {
          const now = Date.now();
          if (now - lastWrite < 500 && percent < 100) return;
          lastWrite = now;
          updateProgress.run('running', Math.min(99, Math.max(2, percent)), processed || 0, jobId);
        },
      });

      // Модель иногда вставляет «сырые» ключи в скобках или кавычках —
      // вырезаем такие пояснения до проверки SEO и сохранения версии.
      let finalText = stripSeoGlosses(result.text, seoKeys);
      let seoReport = seoKeys.length ? buildSeoReport(seoKeys, finalText) : null;

      // Если модель пропустила ключи, делаем один добор: просим вписать
      // только недостающие слова, минимально меняя готовый текст.
      if (seoReport && seoReport.used < seoReport.total) {
        const missing = seoReport.keys.filter((item) => !item.present).map((item) => item.key);
        const factsBefore = buildReport(document.source_text, finalText);
        try {
          updateProgress.run('running', 90, document.source_text.length, jobId);
          const fix = await provider.rewrite({
            text: finalText,
            style,
            styleId: style.id,
            seoKeys: missing,
            mode: 'seo-fix',
            signal: controller.signal,
            onProgress: () => {},
          });

          const fixedText = stripSeoGlosses(fix.text, seoKeys);
          const fixedReport = buildSeoReport(seoKeys, fixedText);
          const factsAfter = buildReport(document.source_text, fixedText);

          // Принимаем добор, только если ключей стало больше и факты не потерялись.
          if (
            fixedReport.used > seoReport.used &&
            factsAfter.found >= factsBefore.found
          ) {
            finalText = fixedText;
            seoReport = fixedReport;
            logger.info('seo keys added on retry', {
              jobId,
              before: seoReport.used,
              after: fixedReport.used,
              missing,
            });
          } else {
            logger.warn('seo retry rejected', {
              jobId,
              seoBefore: seoReport.used,
              seoAfter: fixedReport.used,
              factsBefore: factsBefore.found,
              factsAfter: factsAfter.found,
            });
          }
        } catch (error) {
          logger.warn('seo retry skipped', { jobId, reason: error.message });
        }
      }

      const facts = buildReport(document.source_text, finalText);

      const number = nextVersionNumber.get(document.id).next;
      clearCurrent.run(document.id);
      const info = insertVersion.run(
        document.id,
        number,
        style.id,
        seoKeys.length ? JSON.stringify(seoKeys) : null,
        seoReport ? JSON.stringify(seoReport) : null,
        finalText,
        result.model,
        result.promptVersion
      );
      const versionId = Number(info.lastInsertRowid);

      insertFacts.run(
        versionId,
        JSON.stringify(facts.entitiesFound),
        JSON.stringify(facts.entitiesMissing),
        facts.status
      );

      updateJob.run('done', 100, document.source_text.length, versionId, null, null,
        new Date().toISOString(), jobId);

      logger.info('rewrite done', {
        jobId,
        documentId: document.id,
        versionId,
        chars: document.source_text.length,
        model: result.model,
        mode,
      });

      return versionId;
    } catch (error) {
      const aborted = controller.signal.aborted;
      const code = aborted
        ? 'TIMEOUT'
        : error.code || 'LLM_ERROR';
      const message = aborted
        ? 'Сервис не ответил за 60 секунд. Исходный текст сохранён'
        : error.code === 'LLM_AUTH'
          ? 'Провайдер отклонил ключ. Проверьте настройки на сервере'
          : error.code === 'LLM_NO_KEY'
            ? 'Ключ GigaChat не настроен на сервере'
            : error.code === 'LLM_RATE_LIMIT'
              ? 'GigaChat ограничил частоту запросов. Попробуйте через минуту'
              : error.code === 'LLM_TRUNCATED'
                ? 'Модель не уложилась в лимит ответа. Сократите текст или разбейте его на части'
                : 'Не удалось переписать текст. Попробуйте ещё раз';

      updateJob.run('failed', 0, 0, null, code, message, new Date().toISOString(), jobId);
      logger.warn('rewrite failed', { jobId, code, reason: error.message });
      return null;
    } finally {
      clearTimeout(timeout);
      activeJobs.delete(jobId);
    }
  }

  return {
    /** Создаёт задачу и запускает её в фоне. */
    start({ document, owner, styleId, mode = 'rewrite', seoKeys = [] }) {
      const style = getStyle.get(styleId);
      if (!style) throw new HttpError(400, 'BAD_STYLE', 'Неизвестный стиль');

      const id = crypto.randomUUID();
      insertJob.run(
        id,
        document.id,
        owner.userId,
        owner.guestId,
        styleId,
        mode,
        seoKeys.length ? JSON.stringify(seoKeys) : null,
        document.source_text.length,
        providers.active
      );

      // Не блокируем HTTP-ответ: задача живёт в фоне.
      setImmediate(() => {
        execute(id, document, owner, style, seoKeys, mode).catch((error) => {
          logger.error('job crashed', { jobId: id, reason: error.message });
        });
      });

      return toDto(getJobRow.get(id));
    },

    get(jobId, owner) {
      const row = getJobRow.get(jobId);
      if (!row) throw notFound('Задача не найдена');
      const sameUser = row.user_id && owner.userId && row.user_id === owner.userId;
      const sameGuest = row.guest_session_id && row.guest_session_id === owner.guestId;
      if (!sameUser && !sameGuest) throw notFound('Задача не найдена');
      return toDto(row);
    },

    cancel(jobId, owner) {
      const row = getJobRow.get(jobId);
      if (!row) throw notFound('Задача не найдена');
      const sameUser = row.user_id && owner.userId && row.user_id === owner.userId;
      const sameGuest = row.guest_session_id && row.guest_session_id === owner.guestId;
      if (!sameUser && !sameGuest) throw notFound('Задача не найдена');

      const controller = activeJobs.get(jobId);
      if (controller) controller.abort();
      return { cancelled: Boolean(controller) };
    },
  };
}

module.exports = { createRewriteService };
