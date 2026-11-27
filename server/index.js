'use strict';

const http = require('node:http');
const path = require('node:path');

const { loadConfig } = require('./lib/config.js');
const { createLogger } = require('./lib/logger.js');
const { openDatabase } = require('./lib/db.js');
const { createRouter } = require('./http/router.js');
const { readJson, sendJson, sendError } = require('./http/json.js');
const { serveStatic } = require('./http/static.js');

const { createAuthService } = require('./services/authService.js');
const { createUsageService } = require('./services/usageService.js');
const { createRewriteService } = require('./services/rewriteService.js');
const { createUniquenessService } = require('./services/uniquenessService.js');
const { createWordstatService } = require('./services/wordstatService.js');
const { createProviderRegistry } = require('./providers/index.js');

async function main() {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);

  const dbPath = path.join(config.dataDir, config.dbFile);
  const db = openDatabase(dbPath);

  const providers = createProviderRegistry(config, logger);
  const services = {
    providers,
    authService: createAuthService(db, config),
    usageService: createUsageService(db, config),
    uniquenessService: createUniquenessService(config, logger),
    wordstatService: createWordstatService(config, logger),
  };
  services.rewriteService = createRewriteService(db, config, providers, logger);

  const promotedAdmins = services.authService.syncAdmins();
  if (promotedAdmins.length) {
    logger.info('admins promoted from ADMIN_EMAILS', { count: promotedAdmins.length });
  }

  const router = createRouter();
  const ctx = { db, config, logger, services };

  require('./routes/meta.js')(router, ctx);
  require('./routes/auth.js')(router, ctx);
  require('./routes/documents.js')(router, ctx);
  require('./routes/versions.js')(router, ctx);
  require('./routes/wordstat.js')(router, ctx);
  require('./routes/billing.js')(router, ctx);
  require('./routes/admin.js')(router, ctx);

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);

    try {
      if (pathname.startsWith('/api/')) {
        // CORS для прямого доступа с Vite dev-сервера.
        if (config.env !== 'production') {
          const origin = req.headers.origin;
          if (origin) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Access-Control-Allow-Credentials', 'true');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
          }
        }

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        const matched = router.match(req.method, pathname);
        if (!matched) {
          sendJson(res, 404, {
            error: { code: 'NOT_FOUND', message: `Маршрут ${req.method} ${pathname} не найден` },
          });
          return;
        }
        if (matched.methodNotAllowed) {
          sendJson(res, 405, {
            error: { code: 'METHOD_NOT_ALLOWED', message: 'Метод не поддерживается' },
          });
          return;
        }

        // Access-токен живёт 15 минут; если он истёк, сессию восстанавливаем
        // по refresh-токену, иначе F5 выкидывал бы пользователя в гостя.
        const user = services.authService.currentUserWithRefresh(req, res);
        const guestId = services.authService.ensureGuest(req, res);

        // multipart/form-data читает сам роут (readMultipart), поток нельзя
        // забирать в JSON-парсер — иначе 400 «Некорректный JSON».
        const requestType = String(req.headers['content-type'] || '');
        const body = requestType.startsWith('multipart/form-data')
          ? {}
          : await readJson(req);

        const query = {};
        for (const [key, value] of url.searchParams.entries()) query[key] = value;

        const result = await matched.handler({
          req,
          res,
          body,
          query,
          params: matched.params,
          user,
          guestId,
          requestId,
        });

        if (result && result.handled) return;
        if (!res.headersSent) sendJson(res, 200, result ?? { ok: true });
        return;
      }

      // Статика собранного фронтенда + SPA fallback.
      if (serveStatic(req, res, pathname, logger)) return;

      if (req.method === 'GET' && !pathname.startsWith('/assets/')) {
        if (serveStatic(req, res, '/index.html', logger)) return;
        sendJson(res, 404, {
          error: {
            code: 'CLIENT_NOT_BUILT',
            message: 'Фронтенд не собран. Выполните npm run build или откройте Vite dev-сервер',
          },
        });
        return;
      }

      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
    } catch (error) {
      sendError(res, error, logger, requestId);
    } finally {
      logger.debug('request', {
        requestId,
        method: req.method,
        path: pathname,
        ms: Date.now() - startedAt,
        status: res.statusCode,
      });
    }
  });

  server.listen(config.port, () => {
    logger.info('server started', {
      port: config.port,
      env: config.env,
      provider: providers.active,
      textru: Boolean(config.textRuApiKey),
      db: dbPath,
      envFiles: config.loadedFiles.length,
    });

    if (!config.textRuApiKey) {
      logger.warn('TEXT_RU_API_KEY не задан — проверка уникальности вернёт ошибку конфигурации');
    }
    if (config.jwtSecretIsDefault) {
      logger.warn('JWT_SECRET не задан — используется dev-значение, для production обязателен');
    }
    process.stdout.write(`\n  Приложение: http://localhost:${config.port}\n\n`);
  });

  const shutdown = () => {
    logger.info('shutting down');
    server.close(() => {
      try {
        db.close();
      } catch {
        /* ignore */
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  process.stderr.write(`Не удалось запустить сервер: ${error.message}\n`);
  process.exit(1);
});
