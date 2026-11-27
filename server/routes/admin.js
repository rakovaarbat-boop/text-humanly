'use strict';

const { badRequest, forbidden, notFound } = require('../lib/validate.js');

module.exports = (router, ctx) => {
  const { db, config, services, logger } = ctx;

  // В development консоль открыта для демонстрации; в production — только admin.
  const guard = (user) => {
    if (config.env === 'production' && (!user || user.role !== 'admin')) {
      throw forbidden('Консоль доступна только администратору');
    }
  };

  router.get('/api/admin/operations', async ({ user }) => {
    guard(user);
    const rows = db
      .prepare(
        `SELECT j.*, d.title AS document_title
         FROM generation_jobs j LEFT JOIN documents d ON d.id = j.document_id
         ORDER BY j.started_at DESC LIMIT 100`
      )
      .all();

    return {
      operations: rows.map((row) => ({
        id: row.id,
        documentId: row.document_id,
        documentTitle: row.document_title,
        styleId: row.style_id,
        mode: row.mode,
        status: row.status,
        progress: row.progress,
        provider: row.provider,
        errorCode: row.error_code,
        errorMessage: row.error_message,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
      })),
      updatedAt: new Date().toISOString(),
    };
  });

  router.get('/api/admin/errors', async ({ user }) => {
    guard(user);
    const rows = db
      .prepare(
        `SELECT id, document_id, style_id, error_code, error_message, provider, started_at, finished_at
         FROM generation_jobs WHERE status = 'failed' ORDER BY started_at DESC LIMIT 100`
      )
      .all();

    const uniquenessErrors = db
      .prepare(
        `SELECT id, version_id, error_code, error_message, started_at, finished_at
         FROM uniqueness_checks WHERE status = 'error' ORDER BY started_at DESC LIMIT 50`
      )
      .all();

    return { errors: rows, uniquenessErrors };
  });

  router.get('/api/admin/limits', async ({ user }) => {
    guard(user);
    const rows = db
      .prepare(
        `SELECT session_key, date, generations_used FROM usage_counters
         WHERE date = ? ORDER BY generations_used DESC`
      )
      .all(new Date().toISOString().slice(0, 10));

    return {
      guestDailyLimit: config.guestDailyLimit,
      userDailyLimit: config.defaultUserLimit,
      defaultUserLimit: config.defaultUserLimit,
      proDailyLimit: config.proDailyLimit,
      counters: rows,
    };
  });

  /** Пользователи с тарифом, лимитом и расходом за сегодня. */
  router.get('/api/admin/users', async ({ user }) => {
    guard(user);
    const day = new Date().toISOString().slice(0, 10);

    const rows = db
      .prepare(
        `SELECT u.id, u.email, u.role, u.status, u.plan, u.unlimited,
                u.plan_expires_at, u.created_at,
                COALESCE(c.generations_used, 0) AS used_today
         FROM users u
         LEFT JOIN usage_counters c
           ON c.session_key = 'user:' || u.id AND c.date = ?
         ORDER BY u.created_at DESC
         LIMIT 200`
      )
      .all(day);

    return {
      users: rows.map((row) => {
        const plan = services.usageService.planOf(row);
        const unlimited = Number(row.unlimited) === 1;
        return {
          id: row.id,
          email: row.email,
          role: row.role,
          status: row.status,
          plan,
          unlimited,
          planExpiresAt: row.plan_expires_at || null,
          dailyLimit: unlimited
            ? null
            : plan === 'pro'
              ? config.proDailyLimit
              : config.defaultUserLimit,
          usedToday: row.used_today,
          createdAt: row.created_at,
        };
      }),
      limits: {
        guestDailyLimit: config.guestDailyLimit,
        defaultUserLimit: config.defaultUserLimit,
        proDailyLimit: config.proDailyLimit,
      },
    };
  });

  /**
   * Выдача тарифа и безлимита из админки.
   * body: { plan: 'free'|'pro', unlimited: boolean, days?: number }
   */
  router.post('/api/admin/users/:id/plan', async ({ user, params, body }) => {
    guard(user);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
    if (!target) throw notFound('Пользователь не найден');

    const plan = body.plan === undefined ? target.plan || 'free' : String(body.plan);
    if (!['free', 'pro'].includes(plan)) {
      throw badRequest('BAD_PLAN', 'Тариф может быть только free или pro');
    }

    const unlimited =
      body.unlimited === undefined ? Number(target.unlimited) === 1 : Boolean(body.unlimited);

    let expires = target.plan_expires_at || null;
    if (plan === 'pro') {
      const days = Math.min(Math.max(Number(body.days) || config.proDurationDays, 1), 3650);
      expires = new Date(Date.now() + days * 86400000).toISOString();
    } else {
      expires = null;
    }

    db.prepare('UPDATE users SET plan = ?, unlimited = ?, plan_expires_at = ? WHERE id = ?').run(
      plan,
      unlimited ? 1 : 0,
      expires,
      target.id
    );

    logger.info('admin plan update', {
      adminId: user?.id ?? null,
      userId: target.id,
      plan,
      unlimited,
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id);
    return {
      user: {
        id: updated.id,
        email: updated.email,
        plan: updated.plan,
        unlimited: Number(updated.unlimited) === 1,
        planExpiresAt: updated.plan_expires_at || null,
        dailyLimit:
          Number(updated.unlimited) === 1
            ? null
            : updated.plan === 'pro'
              ? config.proDailyLimit
              : config.defaultUserLimit,
      },
    };
  });

  router.post('/api/admin/jobs/:id/retry', async ({ user, params }) => {
    guard(user);
    const job = db.prepare('SELECT * FROM generation_jobs WHERE id = ?').get(params.id);
    if (!job) throw notFound('Задача не найдена');
    if (job.status !== 'failed') {
      throw forbidden('Повторить можно только неуспешную задачу');
    }

    const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(job.document_id);
    if (!document) throw notFound('Документ не найден');

    const next = services.rewriteService.start({
      document,
      owner: { userId: job.user_id, guestId: job.guest_session_id },
      styleId: job.style_id,
      mode: job.mode,
      seoKeys: job.seo_keys ? JSON.parse(job.seo_keys) : [],
    });

    logger.info('admin retry', { jobId: job.id, newJobId: next.id });
    return { job: next };
  });
};
