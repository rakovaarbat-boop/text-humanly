'use strict';

const crypto = require('node:crypto');
const { hashPassword, verifyPassword, sign, verify, sha256 } = require('../lib/crypto.js');
const { HttpError, badRequest, unauthorized } = require('../lib/validate.js');

const GUEST_COOKIE = 'guest_id';
const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

function cookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
  if (options.expires) parts.push(`Expires=${new Date(options.expires).toUTCString()}`);
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

function createAuthService(db, config) {
  const findUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const findUserById = db.prepare('SELECT * FROM users WHERE id = ?');
  const insertUser = db.prepare(
    `INSERT INTO users (email, password_hash, role, daily_limit)
     VALUES (?, ?, 'user', ?)`
  );
  const insertRefresh = db.prepare(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
  );
  const deleteRefresh = db.prepare('DELETE FROM refresh_tokens WHERE token_hash = ?');
  const findRefresh = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?');
  const deleteExpired = db.prepare("DELETE FROM refresh_tokens WHERE expires_at < datetime('now')");
  const setRole = db.prepare('UPDATE users SET role = ? WHERE email = ?');

  const adminEmails = new Set(
    (config.adminEmails || []).map((item) => String(item).toLowerCase())
  );
  const isConfiguredAdmin = (email) =>
    Boolean(email) && adminEmails.has(String(email).toLowerCase());

  const publicUser = (row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    dailyLimit: row.daily_limit,
    plan: row.plan || 'free',
    unlimited: Number(row.unlimited) === 1,
    planExpiresAt: row.plan_expires_at || null,
    status: row.status,
    createdAt: row.created_at,
  });

  function issueTokens(user) {
    const accessToken = sign(
      { sub: user.id, role: user.role },
      config.jwtSecret,
      config.accessTtlSeconds
    );

    const refreshRaw = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + config.refreshTtlDays * 86400000);
    insertRefresh.run(user.id, sha256(refreshRaw), expires.toISOString());

    return { accessToken, refreshRaw, refreshExpires: expires };
  }

  /** Добавляет cookie к уже установленным, не затирая гостевую. */
  function appendCookies(res, values) {
    const existing = res.getHeader('Set-Cookie');
    const list = Array.isArray(existing) ? [...existing] : existing ? [existing] : [];
    res.setHeader('Set-Cookie', [...list, ...values]);
  }

  function setAuthCookies(res, tokens) {
    appendCookies(res, [
      cookie(ACCESS_COOKIE, tokens.accessToken, {
        maxAge: config.accessTtlSeconds,
        secure: config.cookieSecure,
      }),
      cookie(REFRESH_COOKIE, tokens.refreshRaw, {
        maxAge: config.refreshTtlDays * 86400,
        expires: tokens.refreshExpires,
        secure: config.cookieSecure,
      }),
    ]);
  }

  return {
    parseCookies,
    cookie,
    setAuthCookies,
    GUEST_COOKIE,
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    publicUser,

    register({ email, password }) {
      if (findUserByEmail.get(email)) {
        throw badRequest('EMAIL_TAKEN', 'Пользователь с таким email уже зарегистрирован');
      }
      const hash = hashPassword(password);
      const info = insertUser.run(email, hash, config.defaultUserLimit);

      // Админ из ADMIN_EMAILS сразу получает доступ к консоли.
      if (isConfiguredAdmin(email)) {
        setRole.run('admin', email);
      }

      const user = findUserById.get(Number(info.lastInsertRowid));
      return { user, tokens: issueTokens(user) };
    },

    /**
     * Синхронизирует роль admin для адресов из ADMIN_EMAILS.
     * Нужна для production: без неё админка закрыта и выдать Pro некому.
     */
    syncAdmins() {
      const promoted = [];
      for (const email of config.adminEmails || []) {
        const user = findUserByEmail.get(email);
        if (!user || user.role === 'admin') continue;
        setRole.run('admin', email);
        promoted.push(email);
      }
      return promoted;
    },

    login({ email, password }) {
      const user = findUserByEmail.get(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new HttpError(401, 'BAD_CREDENTIALS', 'Неверный email или пароль');
      }
      if (user.status !== 'active') {
        throw new HttpError(403, 'ACCOUNT_BLOCKED', 'Аккаунт заблокирован');
      }
      return { user, tokens: issueTokens(user) };
    },

    refresh(req) {
      const cookies = parseCookies(req);
      const raw = cookies[REFRESH_COOKIE];
      if (!raw) throw unauthorized('Сессия истекла, войдите снова');

      const hash = sha256(raw);
      const row = findRefresh.get(hash);
      if (!row) throw unauthorized('Сессия истекла, войдите снова');

      if (new Date(row.expires_at).getTime() < Date.now()) {
        deleteRefresh.run(hash);
        throw unauthorized('Сессия истекла, войдите снова');
      }

      const user = findUserById.get(row.user_id);
      if (!user) throw unauthorized('Сессия истекла, войдите снова');

      deleteRefresh.run(hash);
      deleteExpired.run();
      return { user, tokens: issueTokens(user) };
    },

    logout(req, res) {
      const cookies = parseCookies(req);
      if (cookies[REFRESH_COOKIE]) deleteRefresh.run(sha256(cookies[REFRESH_COOKIE]));
      res.setHeader('Set-Cookie', [
        cookie(ACCESS_COOKIE, '', { maxAge: 0 }),
        cookie(REFRESH_COOKIE, '', { maxAge: 0 }),
      ]);
    },

    /** Возвращает пользователя по access-токену или null. */
    currentUser(req) {
      const cookies = parseCookies(req);
      const payload = verify(cookies[ACCESS_COOKIE], config.jwtSecret);
      if (!payload) return null;
      const user = findUserById.get(payload.sub);
      return user || null;
    },

    /**
     * Пользователь по access-токену, а если он истёк — по refresh-токену.
     * Access-токен живёт 15 минут, refresh — 30 дней, поэтому без этой
     * проверки после истечения access пользователя выкидывало в гостя.
     *
     * Refresh здесь не ротируется: при загрузке страницы параллельно уходит
     * несколько API-запросов, и ротация ломала бы половину из них.
     * Явный POST /api/auth/refresh по-прежнему ротирует токен.
     */
    currentUserWithRefresh(req, res) {
      const cookies = parseCookies(req);

      const payload = verify(cookies[ACCESS_COOKIE], config.jwtSecret);
      if (payload) {
        const user = findUserById.get(payload.sub);
        if (user) return user;
      }

      const raw = cookies[REFRESH_COOKIE];
      if (!raw) return null;

      const hash = sha256(raw);
      const row = findRefresh.get(hash);
      if (!row) return null;

      if (new Date(row.expires_at).getTime() < Date.now()) {
        deleteRefresh.run(hash);
        return null;
      }

      const user = findUserById.get(row.user_id);
      if (!user || user.status !== 'active') return null;

      // Выдаём только новый access-токен, refresh остаётся прежним.
      const accessToken = sign(
        { sub: user.id, role: user.role },
        config.jwtSecret,
        config.accessTtlSeconds
      );
      appendCookies(res, [
        cookie(ACCESS_COOKIE, accessToken, {
          maxAge: config.accessTtlSeconds,
          secure: config.cookieSecure,
        }),
      ]);

      return user;
    },

    /** Гарантирует cookie гостя, чтобы работали лимиты и история гостя. */
    ensureGuest(req, res) {
      if (req._guestId) return req._guestId;

      const cookies = parseCookies(req);
      let guestId = cookies[GUEST_COOKIE];
      if (!guestId) {
        guestId = crypto.randomUUID();
        const existing = res.getHeader('Set-Cookie');
        const list = Array.isArray(existing) ? [...existing] : existing ? [existing] : [];
        list.push(cookie(GUEST_COOKIE, guestId, { maxAge: 60 * 60 * 24 * 30 }));
        res.setHeader('Set-Cookie', list);
      }
      req._guestId = guestId;
      return guestId;
    },
  };
}

module.exports = { createAuthService, parseCookies };
