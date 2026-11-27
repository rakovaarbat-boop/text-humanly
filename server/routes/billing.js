'use strict';

const { HttpError, badRequest, unauthorized } = require('../lib/validate.js');

/**
 * Тарифы и демо-оплата.
 *
 * В MVP нет платёжного шлюза: активация Pro — это запись плана в users
 * с датой окончания. Роут готов к замене на реальный вебхук платёжной
 * системы: достаточно заменить тело activate на проверку платежа.
 */
module.exports = (router, ctx) => {
  const { db, config, services, logger } = ctx;
  const { authService, usageService } = services;

  const findUser = db.prepare('SELECT * FROM users WHERE id = ?');
  const setPlan = db.prepare('UPDATE users SET plan = ?, plan_expires_at = ? WHERE id = ?');

  const sessionPayload = (req, res, user) => {
    const guestId = authService.ensureGuest(req, res);
    const sessionKey = user ? `user:${user.id}` : `guest:${guestId}`;
    const plan = usageService.describe(user, sessionKey);
    return {
      user: user ? authService.publicUser(user) : null,
      role: user ? user.role : 'guest',
      plan: plan.plan,
      planName: plan.planName,
      unlimited: plan.unlimited,
      planExpiresAt: plan.planExpiresAt,
      dailyLimit: plan.dailyLimit,
      limit: plan.limit,
      limits: {
        guestDailyLimit: config.guestDailyLimit,
        defaultUserLimit: config.defaultUserLimit,
        proDailyLimit: config.proDailyLimit,
      },
    };
  };

  /** Витрина тарифов: лимиты и цена. */
  router.get('/api/plans', async ({ req, res, user }) => {
    const guestId = authService.ensureGuest(req, res);
    const sessionKey = user ? `user:${user.id}` : `guest:${guestId}`;
    const current = usageService.describe(user, sessionKey);

    return {
      plans: usageService.plans(),
      current: {
        plan: current.plan,
        planName: current.planName,
        unlimited: current.unlimited,
        planExpiresAt: current.planExpiresAt,
        dailyLimit: current.dailyLimit,
      },
      available: Boolean(user),
      note: user ? null : 'Войдите или зарегистрируйтесь, чтобы активировать Pro',
      demoBilling: Boolean(config.demoBilling),
      durationDays: config.proDurationDays,
    };
  });

  /** Демо-активация Pro без оплаты. В production выключена (DEMO_BILLING=false). */
  router.post('/api/billing/activate', async ({ req, res, user, body }) => {
    if (!user) throw unauthorized('Войдите, чтобы активировать тариф');
    if (!config.demoBilling) {
      throw new HttpError(
        402,
        'BILLING_DISABLED',
        'Оплата пока не подключена. Тариф Pro выдаёт администратор',
        { demoBilling: false }
      );
    }

    const plan = String(body.plan || 'pro').toLowerCase();
    if (plan !== 'pro') {
      throw badRequest('BAD_PLAN', 'Активировать можно только тариф Pro');
    }

    const days = Math.min(Math.max(Number(body.days) || config.proDurationDays, 1), 3650);
    const expires = new Date(Date.now() + days * 86400000).toISOString();
    setPlan.run('pro', expires, user.id);

    const updated = findUser.get(user.id);
    logger.info('plan activated', { userId: user.id, plan: 'pro', days });

    return {
      ...sessionPayload(req, res, updated),
      activated: { plan: 'pro', expiresAt: expires, days },
    };
  });

  /** Возврат на базовый тариф. */
  router.post('/api/billing/cancel', async ({ req, res, user }) => {
    if (!user) throw unauthorized('Войдите, чтобы изменить тариф');

    setPlan.run('free', null, user.id);
    const updated = findUser.get(user.id);
    logger.info('plan cancelled', { userId: user.id });

    return { ...sessionPayload(req, res, updated), cancelled: true };
  });
};
