'use strict';

module.exports = (router, ctx) => {
  const { db, config, services, logger } = ctx;

  router.get('/api/health', async () => ({
    ok: !config.jwtSecretIsDefault && Boolean(config.textRuApiKey),
    version: '0.1.0',
    env: config.env,
    db: 'sqlite',
    llm: services.providers.active,
    providers: services.providers.available,
    gigachat: services.providers.gigachatReady,
    gigachatModel: config.gigaChatModel,
    textru: Boolean(config.textRuApiKey),
    wordstat: services.wordstatService.configured,
    missing: [
      ...(config.textRuApiKey ? [] : ['TEXT_RU_API_KEY']),
      ...(services.wordstatService.configured
        ? []
        : ['YANDEX_WORDSTAT_API_KEY', 'YANDEX_WORDSTAT_FOLDER_ID']),
      ...(config.jwtSecretIsDefault ? ['JWT_SECRET'] : []),
      ...(config.jwtRefreshSecretIsDefault ? ['JWT_REFRESH_SECRET'] : []),
    ],
    envFiles: config.loadedFiles.length,
    time: new Date().toISOString(),
  }));

  router.get('/api/meta/styles', async () => {
    const rows = db.prepare('SELECT id, name, description FROM styles ORDER BY sort_order').all();
    return {
      styles: rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
      })),
    };
  });

  router.get('/api/meta/limits', async () => ({
    guestDailyLimit: config.guestDailyLimit,
    defaultUserLimit: config.defaultUserLimit,
    userDailyLimit: config.defaultUserLimit,
    proDailyLimit: config.proDailyLimit,
    maxTextChars: config.maxTextChars,
    maxUploadMb: config.maxUploadMb,
    rewriteTimeoutMs: config.rewriteTimeoutMs,
  }));

  logger.debug('meta routes ready');
};
