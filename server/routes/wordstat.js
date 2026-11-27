'use strict';

const { badRequest, seoKeys: vSeo } = require('../lib/validate.js');

module.exports = (router, ctx) => {
  const { services } = ctx;
  const { authService, wordstatService } = services;

  /** Подбор ключей по тексту или по уже введённым SEO-ключам. */
  router.post('/api/wordstat/suggest', async ({ req, res, user, body }) => {
    const guestId = authService.ensureGuest(req, res);
    const sessionKey = user ? `user:${user.id}` : `guest:${guestId}`;

    const text = typeof body.text === 'string' ? body.text.slice(0, 50000) : '';
    const keys = vSeo(body.seoKeys);

    if (!text.trim() && keys.length === 0) {
      throw badRequest('VALIDATION', 'Вставьте текст или укажите хотя бы один SEO-ключ');
    }

    const limit = Number.parseInt(body.limit, 10) || 20;

    const result = await wordstatService.suggest({
      text,
      seoKeys: keys,
      limit,
      sessionKey,
    });

    return {
      seeds: result.seeds,
      items: result.items,
      cached: result.cached,
      region: '225',
      provider: 'yandex-wordstat',
    };
  });

  router.get('/api/wordstat/status', async () => ({
    configured: wordstatService.configured,
  }));
};
