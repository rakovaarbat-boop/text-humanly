'use strict';

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (code, message, details) => new HttpError(400, code, message, details);
const unauthorized = (message = 'Требуется вход') => new HttpError(401, 'UNAUTHORIZED', message);
const forbidden = (message = 'Недостаточно прав') => new HttpError(403, 'FORBIDDEN', message);
const notFound = (message = 'Не найдено') => new HttpError(404, 'NOT_FOUND', message);
const tooMany = (message, details) => new HttpError(429, 'LIMIT_EXCEEDED', message, details);

function assert(condition, error) {
  if (!condition) throw error;
}

function str(value, { name = 'value', min = 0, max = 100000, trim = true } = {}) {
  assert(typeof value === 'string', badRequest('VALIDATION', `Поле ${name} должно быть строкой`));
  const result = trim ? value.trim() : value;
  assert(result.length >= min, badRequest('VALIDATION', `Поле ${name} слишком короткое`));
  assert(result.length <= max, badRequest('VALIDATION', `Поле ${name} слишком длинное (максимум ${max})`));
  return result;
}

function int(value, { name = 'value', min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number.parseInt(value, 10);
  assert(Number.isFinite(parsed), badRequest('VALIDATION', `Поле ${name} должно быть числом`));
  assert(parsed >= min && parsed <= max, badRequest('VALIDATION', `Поле ${name} вне допустимого диапазона`));
  return parsed;
}

function email(value) {
  const result = str(value, { name: 'email', min: 5, max: 254 }).toLowerCase();
  assert(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(result), badRequest('VALIDATION', 'Некорректный email'));
  return result;
}

function password(value) {
  return str(value, { name: 'пароль', min: 8, max: 200, trim: false });
}

/**
 * SEO-ключи: массив строк или строка через запятую.
 * Нормализует, убирает дубли, ограничивает количество и длину.
 */
function seoKeys(value) {
  if (value === undefined || value === null) return [];
  let list = value;
  if (typeof value === 'string') list = value.split(/[,;\n]/);
  assert(Array.isArray(list), badRequest('VALIDATION', 'SEO-ключи должны быть списком'));
  const result = [];
  for (const item of list) {
    const key = String(item || '').trim();
    if (!key) continue;
    if (key.length > 60) {
      throw badRequest('VALIDATION', 'SEO-ключ длиннее 60 символов');
    }
    const normalized = key.toLowerCase();
    if (!result.includes(normalized)) result.push(normalized);
  }
  assert(result.length <= 20, badRequest('VALIDATION', 'Не больше 20 SEO-ключей'));
  return result;
}

module.exports = {
  HttpError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  tooMany,
  assert,
  str,
  int,
  email,
  password,
  seoKeys,
};
