'use strict';

/**
 * Минимальный роутер: метод + шаблон вида /api/documents/:id.
 */
function createRouter() {
  const routes = [];

  const add = (method, pattern, handler) => {
    const keys = [];
    const source = pattern
      .replace(/\/:([a-zA-Z0-9_]+)/g, (_, key) => {
        keys.push(key);
        return '/([^/]+)';
      })
      .replace(/\*/g, '.*');
    routes.push({ method, regex: new RegExp(`^${source}/?$`), keys, handler });
  };

  const router = {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    patch: (pattern, handler) => add('PATCH', pattern, handler),
    delete: (pattern, handler) => add('DELETE', pattern, handler),

    match(method, pathname) {
      let pathMatched = false;
      for (const route of routes) {
        const match = route.regex.exec(pathname);
        if (!match) continue;
        pathMatched = true;
        if (route.method !== method) continue;
        const params = {};
        route.keys.forEach((key, index) => {
          params[key] = decodeURIComponent(match[index + 1]);
        });
        return { handler: route.handler, params };
      }
      return pathMatched ? { methodNotAllowed: true } : null;
    },
  };

  return router;
}

module.exports = { createRouter };
