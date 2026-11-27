'use strict';

const MONTHS =
  'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря';

const PATTERNS = [
  { type: 'url', re: /https?:\/\/[^\s,;)"']+/g },
  { type: 'date', re: /\b\d{1,2}[.\-/]\d{1,2}[.\-/]\d{2,4}\b/g },
  { type: 'date', re: new RegExp(`\\b\\d{1,2}\\s+(?:${MONTHS})\\b`, 'gi') },
  { type: 'date', re: /\b\d{1,2}:\d{2}\b/g },
  { type: 'money', re: /\d[\d\s]*\s?(?:₽|руб\.?|рублей|р\.)/gi },
  { type: 'percent', re: /\d+(?:[.,]\d+)?\s?%/g },
  { type: 'name', re: /\b[А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+){1,2}\b/g },
];

const NUMBER_RE = /\b\d[\d\s]*(?:[.,]\d+)?\b/g;
const SCALE_AFTER = /^\s*(млрд|млн|тыс|миллиард\w*|миллион\w*|тысяч\w*)\.?/i;

const NAME_STOPWORDS = new Set([
  'Уважаемые', 'Дорогие', 'Например', 'Однако', 'Поэтому', 'Кроме', 'Также',
  'Если', 'Когда', 'Чтобы', 'Благодаря', 'Внимание', 'Здравствуйте', 'Спасибо',
  'Медицинский', 'Центр', 'Клиника', 'Запись', 'Приём', 'Прием', 'Услуги',
  'Подробнее', 'Скидка', 'Консультация', 'Диагностика', 'Лечение', 'Пациентам',
]);

const MONTH_NAMES = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/**
 * Дата в любом привычном виде приводится к «30 ноября 2026»:
 * «30.11.2026», «30/11/2026» и «30 ноября 2026» дают один факт.
 */
function canonicalDate(text) {
  return text.replace(
    /\b(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})\b/g,
    (whole, day, month, year) => {
      const index = Number(month) - 1;
      if (!Number.isInteger(index) || index < 0 || index > 11) return whole;
      const fullYear = year.length === 2 ? `20${year}` : year;
      return `${Number(day)} ${MONTH_NAMES[index]} ${fullYear}`;
    }
  );
}

/**
 * Разрядные слова приводятся к числу: «38 млн» и «38 миллионов»
 * превращаются в «38000000», поэтому считаются одним и тем же фактом.
 * Порядок важен: млрд разбираем раньше млн, млн — раньше тыс.
 */
const SCALES = [
  { re: /(\d+(?:[.,]\d+)?)\s*(?:млрд\.?|миллиард(?:а|ов|ы)?)/giu, factor: 1e9 },
  { re: /(\d+(?:[.,]\d+)?)\s*(?:млн\.?|миллион(?:а|ов|ы)?)/giu, factor: 1e6 },
  { re: /(\d+(?:[.,]\d+)?)\s*(?:тыс\.?|тысяч(?:а|и)?)/giu, factor: 1e3 },
];

function expandScales(text) {
  let result = text;
  for (const { re, factor } of SCALES) {
    result = result.replace(re, (whole, number) => {
      const value = Number.parseFloat(String(number).replace(',', '.'));
      if (!Number.isFinite(value)) return whole;
      return String(Math.round(value * factor));
    });
  }
  return result;
}

function normalize(value) {
  const lowered = canonicalDate(
    String(value)
      .toLowerCase()
      .replace(/ё/g, 'е')
  );

  return expandScales(lowered)
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/,/g, '.');
}

/** Извлекает сущности, которые нельзя терять при переписывании. */
function extractEntities(text) {
  const source = String(text || '');
  const seen = new Set();
  const entities = [];

  const push = (type, value) => {
    const trimmed = String(value).trim();
    if (trimmed.length < 2) return;
    if (type === 'name' && NAME_STOPWORDS.has(trimmed.split(/\s+/)[0])) return;
    const key = `${type}:${normalize(trimmed)}`;
    if (seen.has(key)) return;
    seen.add(key);
    entities.push({ type, value: trimmed, key });
  };

  for (const { type, re } of PATTERNS) {
    for (const raw of source.match(re) || []) {
      // У URL отрезаем знак конца предложения, иначе «...ru/.» не совпадёт.
      const value = type === 'url' ? raw.replace(/[.,;:!?]+$/, '') : raw;
      push(type, value);
    }
  }

  // Числа разбираем отдельно, чтобы забрать разрядное слово:
  // «12,5 тыс.» и «12500» должны давать один и тот же факт.
  NUMBER_RE.lastIndex = 0;
  let match = NUMBER_RE.exec(source);
  while (match) {
    const rawNumber = match[0].trim();
    // «30.11» из даты — это не отдельное число.
    if (/^\d{1,2}[.\-/]\d{1,2}([.\-/]\d{2,4})?$/.test(rawNumber)) {
      match = NUMBER_RE.exec(source);
      continue;
    }
    const after = source.slice(match.index + match[0].length);
    const scale = SCALE_AFTER.exec(after);
    push('number', scale ? `${rawNumber} ${scale[1]}` : rawNumber);
    match = NUMBER_RE.exec(source);
  }

  return entities;
}

/** Сверяет сущности исходника с результатом. */
function buildReport(sourceText, resultText) {
  const entities = extractEntities(sourceText);
  const haystack = normalize(resultText);
  const checked = entities.map((entity) => ({
    ...entity,
    present: haystack.includes(normalize(entity.value)),
  }));

  const found = checked.filter((item) => item.present);
  const missing = checked.filter((item) => !item.present);
  const total = checked.length;
  const coverage = total === 0 ? 100 : Math.round((found.length / total) * 100);

  return {
    status: missing.length === 0 ? 'ok' : 'warning',
    coverage,
    found: found.length,
    total,
    entities: checked,
    entitiesFound: found,
    entitiesMissing: missing,
    checkedAt: new Date().toISOString(),
  };
}

module.exports = { extractEntities, buildReport, normalize };
