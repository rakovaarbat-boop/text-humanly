'use strict';

const fs = require('node:fs');

/**
 * Минимальный парсер .env без внешних зависимостей.
 * Поддерживает комментарии (#), пустые строки, значения в кавычках.
 */
function parseEnvFile(content) {
  const result = {};
  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!key) continue;

    let value = line.slice(eqIndex + 1).trim();
    const isDoubleQuoted = value.length >= 2 && value.startsWith('"') && value.endsWith('"');
    const isSingleQuoted = value.length >= 2 && value.startsWith("'") && value.endsWith("'");
    if (isDoubleQuoted || isSingleQuoted) {
      value = value.slice(1, -1);
    }

    result[key] = value;
  }
  return result;
}

/**
 * Загружает .env из первого существующего файла списка.
 * Уже заданные переменные окружения имеют приоритет и не перезаписываются.
 * Возвращает список фактически прочитанных файлов (пути, без значений).
 */
function loadEnv(candidateFiles) {
  const loaded = [];
  for (const file of candidateFiles) {
    if (!file || !fs.existsSync(file)) continue;

    const parsed = parseEnvFile(fs.readFileSync(file, 'utf8'));
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    loaded.push(file);
  }
  return loaded;
}

module.exports = { parseEnvFile, loadEnv };
