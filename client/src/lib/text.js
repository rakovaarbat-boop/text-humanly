/**
 * Утилиты работы с текстом: подсчёт знаков, извлечение фактов,
 * «человечное» переписывание для демо и пословный дифф.
 */

export function countChars(text) {
  return text.length;
}

export function formatNumber(value) {
  return new Intl.NumberFormat('ru-RU').format(value);
}

/** Русское склонение: plural(3, ['генерация', 'генерации', 'генераций']). */
export function plural(count, forms) {
  const value = Math.abs(Number(count) || 0) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

const MONTHS =
  'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря';

const PATTERNS = [
  { type: 'url', re: /https?:\/\/[^\s,;)"']+/g },
  { type: 'date', re: /\b\d{1,2}[.\-/]\d{1,2}[.\-/]\d{2,4}\b/g },
  { type: 'date', re: new RegExp(`\\b\\d{1,2}\\s+(?:${MONTHS})\\b`, 'gi') },
  { type: 'date', re: /\b\d{1,2}:\d{2}\b/g },
  { type: 'money', re: /\d[\d\s]*\s?(?:₽|руб\.?|рублей|р\.)/gi },
  { type: 'percent', re: /\d+(?:[.,]\d+)?\s?%/g },
  { type: 'number', re: /\b\d[\d\s]*(?:[.,]\d+)?\b/g },
  { type: 'name', re: /\b[А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+){1,2}\b/g },
];

const NAME_STOPWORDS = new Set([
  'Уважаемые', 'Дорогие', 'Например', 'Однако', 'Поэтому', 'Кроме', 'Также',
  'Если', 'Когда', 'Чтобы', 'Благодаря', 'Внимание', 'Здравствуйте', 'Спасибо',
  'Медицинский', 'Центр', 'Клиника', 'Запись', 'Приём', 'Прием', 'Услуги',
  'Подробнее', 'Скидка', 'Консультация', 'Диагностика', 'Лечение', 'Пациентам',
]);

function normalize(value) {
  return String(value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/,/g, '.');
}

export function extractFacts(text) {
  const source = String(text || '');
  if (!source.trim()) return { entities: [], found: 0, total: 0, coverage: 100 };

  const seen = new Set();
  const entities = [];

  for (const { type, re } of PATTERNS) {
    const matches = source.match(re) || [];
    for (const raw of matches) {
      const value = raw.trim();
      if (value.length < 2) continue;
      if (type === 'number' && !/\d/.test(value)) continue;
      if (type === 'name') {
        const first = value.split(/\s+/)[0];
        if (NAME_STOPWORDS.has(first)) continue;
      }
      const key = `${type}:${normalize(value)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entities.push({ type, value, key });
    }
  }

  return { entities, found: entities.length, total: entities.length, coverage: 100 };
}

export function verifyFacts(entities, resultText) {
  const haystack = normalize(resultText);
  const list = entities.map((entity) => ({
    ...entity,
    present: haystack.includes(normalize(entity.value)),
  }));
  const found = list.filter((item) => item.present).length;
  const total = list.length;
  const coverage = total === 0 ? 100 : Math.round((found / total) * 100);
  return {
    entities: list,
    found,
    total,
    coverage,
    status: found === total ? 'ok' : 'warning',
  };
}

const REPLACEMENTS = [
  [/\bосуществляется\b/gi, 'идёт'],
  [/\bосуществляем\b/gi, 'делаем'],
  [/\bв рамках\b/gi, 'в'],
  [/\bв настоящее время\b/gi, 'сейчас'],
  [/\bв целях\b/gi, 'чтобы'],
  [/\bс целью\b/gi, 'чтобы'],
  [/\bнеобходимо отметить,? что\b/gi, 'важно:'],
  [/\bследует отметить,? что\b/gi, 'заметим:'],
  [/\bданный\b/gi, 'этот'],
  [/\bданная\b/gi, 'эта'],
  [/\bданные\b/gi, 'эти'],
  [/\bявляется\b/gi, '—'],
  [/\bявляются\b/gi, '—'],
  [/\bв связи с тем,? что\b/gi, 'потому что'],
  [/\bна сегодняшний день\b/gi, 'сегодня'],
  [/\bвысококвалифицированные специалисты\b/gi, 'опытные врачи'],
  [/\bв кратчайшие сроки\b/gi, 'быстро'],
  [/\bобращаться\b/gi, 'приходить'],
  [/\bполучение\b/gi, 'получить'],
  [/\bпроведение\b/gi, 'провести'],
  [/\bобеспечивает\b/gi, 'даёт'],
];

const STYLE_PREFIX = {
  friendly: '',
  conversational: '',
  expert: '',
  business: '',
  simple: '',
};

/**
 * Демо-переписывание: убирает канцелярит, не трогает числа, имена и ссылки.
 * Реальная генерация появится на бэкенде (провайдер LLM).
 */
export function humanizeText(text, styleId = 'friendly') {
  let result = String(text || '').replace(/\u00a0/g, ' ').replace(/[ \t]{2,}/g, ' ');

  for (const [re, to] of REPLACEMENTS) {
    result = result.replace(re, to);
  }

  result = result
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,.;:!?])(?=[^\s])/g, '$1 ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (styleId === 'simple') {
    result = result.replace(/;\s*/g, '. ');
  }

  const prefix = STYLE_PREFIX[styleId] || '';
  return prefix ? `${prefix}${result}` : result;
}

/* ---------------- Diff ---------------- */

const MAX_TOKENS = 1400;

function tokenize(text) {
  return String(text).match(/\S+\s*|\s+/g) || [];
}

function lcsDiff(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * (m + 1) + j] =
        a[i] === b[j]
          ? dp[(i + 1) * (m + 1) + (j + 1)] + 1
          : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + (j + 1)]);
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + (j + 1)]) {
      ops.push({ type: 'del', text: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'ins', text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ type: 'del', text: a[i] });
    i += 1;
  }
  while (j < m) {
    ops.push({ type: 'ins', text: b[j] });
    j += 1;
  }
  return ops;
}

function merge(ops) {
  const out = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (last && last.type === op.type) last.text += op.text;
    else out.push({ ...op });
  }
  return out;
}

/**
 * Пословный/построчный дифф. Для очень длинных текстов откатывается
 * на сравнение по строкам, чтобы не блокировать интерфейс.
 */
export function diffText(before, after, granularity = 'words') {
  const split = (value) =>
    granularity === 'lines' ? String(value).split(/(\n)/) : tokenize(value);

  let a = split(before);
  let b = split(after);

  if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    a = String(before).split(/(\n)/);
    b = String(after).split(/(\n)/);
  }

  return merge(lcsDiff(a, b));
}

export function diffStats(ops) {
  let removed = 0;
  let added = 0;
  for (const op of ops) {
    const len = op.text.trim().length;
    if (op.type === 'del') removed += len;
    if (op.type === 'ins') added += len;
  }
  return { removed, added };
}
