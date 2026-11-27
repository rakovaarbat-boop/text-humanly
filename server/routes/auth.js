'use strict';

const { email: vEmail, password: vPassword } = require('../lib/validate.js');

module.exports = (router, ctx) => {
  const { db, config, services } = ctx;
  const { authService, usageService } = services;

  const sessionPayload = (req, res, user, guestId) => {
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

  router.post('/api/auth/register', async ({ req, res, body }) => {
    const result = authService.register({
      email: vEmail(body.email),
      password: vPassword(body.password),
    });
    authService.setAuthCookies(res, result.tokens);
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, result.user, guestId);
  });

  router.post('/api/auth/login', async ({ req, res, body }) => {
    const result = authService.login({
      email: vEmail(body.email),
      password: vPassword(body.password),
    });
    authService.setAuthCookies(res, result.tokens);
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, result.user, guestId);
  });

  router.post('/api/auth/refresh', async ({ req, res }) => {
    const result = authService.refresh(req);
    authService.setAuthCookies(res, result.tokens);
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, result.user, guestId);
  });

  router.post('/api/auth/logout', async ({ req, res }) => {
    authService.logout(req, res);
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, null, guestId);
  });

  router.post('/api/auth/guest', async ({ req, res }) => {
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, null, guestId);
  });

  router.post('/api/auth/password-reset', async ({ body }) => {
    const target = vEmail(body.email);
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(target);
    // Не раскрываем, существует ли аккаунт.
    return {
      sent: true,
      demoToken: user ? `demo-${user.id}-${Date.now()}` : null,
      message: 'Если аккаунт существует, ссылка для сброса отправлена',
    };
  });

  router.get('/api/me', async ({ req, res, user }) => {
    const guestId = authService.ensureGuest(req, res);
    return sessionPayload(req, res, user, guestId);
  });
};
