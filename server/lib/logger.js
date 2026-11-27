'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Логи содержат только метаданные. Текст пользователя, ключи и токены
 * в логи не попадают никогда.
 */
function createLogger(level = process.env.LOG_LEVEL || 'info') {
  const threshold = LEVELS[level] || LEVELS.info;

  const emit = (lvl, message, meta) => {
    if (LEVELS[lvl] < threshold) return;
    const payload = { ts: new Date().toISOString(), level: lvl, message };
    if (meta && typeof meta === 'object') {
      for (const [key, value] of Object.entries(meta)) {
        if (value !== undefined) payload[key] = value;
      }
    }
    const line = JSON.stringify(payload);
    if (lvl === 'error' || lvl === 'warn') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  };

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
  };
}

module.exports = { createLogger };
