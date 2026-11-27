'use strict';

const { HttpError, badRequest } = require('../lib/validate.js');

/**
 * Яндекс Вордстат через Yandex Cloud Search API v2.
 *
 * POST {base}/v2/wordstat/topRequests
 *   Authorization: Api-Key <ключ сервисного аккаунта>
 *   { folderId, phrase, regions: ['225'], devices: ['DEVICE_ALL'], numPhrases }
 *
 * Ответ: { totalCount: "19860", results: [{ phrase, count: "11595" }], associations: [...] }
 * count приходит строкой (protobuf int64), поэтому приводим к числу.
 *
 * Требуется роль search-api.editor на каталог, иначе API отвечает
 * 403 PermissionDenied.
 */

const MESSAGES = {
  NO_KEY: 'Ключ Яндекс Вордстата не настроен. Добавьте YANDEX_WORDSTAT_API_KEY в .env',
  NO_FOLDER: 'Не задан YANDEX_WORDSTAT_FOLDER_ID — Вордстат не может определить каталог',
  BAD_KEY: 'Ключ Яндекс Вордстата недействителен. Проверьте YANDEX_WORDSTAT_API_KEY',
  NO_ACCESS:
    'У сервисного аккаунта нет доступа к Вордстату. Выдайте роль search-api.editor на каталог в Yandex Cloud',
  RATE_LIMIT: 'Вордстат ограничил частоту запросов. Попробуйте через минуту',
  NETWORK: 'Не удалось связаться с Яндекс Вордстатом. Проверьте интернет',
  TIMEOUT: 'Вордстат не ответил вовремя. Попробуйте ещё раз',
  EMPTY: 'Не удалось подобрать ключи: в тексте нет подходящих слов',
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX = 200;
const MAX_API_CALLS = 5;
/** Слишком общие одиночные слова дают мусорную выдачу — не берём их. */
const MAX_BROAD_TOTAL = 500000;
/** Фразы с частотностью ниже порога — мусор для подсказок. */
const MIN_PHRASE_COUNT = 30;
/** Максимальная длина подсказки в словах. */
const MAX_PHRASE_WORDS = 7;

/**
 * Эвристика частей речи без морфологического словаря.
 * Нужна, чтобы отличать «прилагательное + существительное»
 * («ультразвуковое исследование») от случайных пар слов.
 */
const NOUN_SUFFIXES = [
  'ание', 'ение', 'ование', 'аний', 'ений', 'ания', 'ения', 'ании', 'ении',
  'тие', 'ние', 'ость', 'есть', 'ция', 'ация', 'изм', 'тель', 'ник', 'чик',
  'щик', 'ство', 'ие',
];

const ADJECTIVE_ENDINGS = [
  'ыми', 'ими', 'ого', 'его', 'ому', 'ему',
  'ая', 'яя', 'ое', 'ее', 'ые', 'их', 'ых', 'ую', 'юю',
  'ый', 'ий', 'ой', 'ым', 'им',
];

const VOWEL_LETTER = /^[аеёиоуыэюя]$/u;

/** Служебные слова, которые не годятся как основа запроса. */
const STOP_WORDS = new Set([
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все',
  'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по',
  'только', 'ее', 'мне', 'было', 'вот', 'от', 'меня', 'еще', 'нет', 'о', 'из',
  'ему', 'теперь', 'когда', 'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или',
  'ни', 'быть', 'был', 'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь',
  'там', 'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть',
  'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб', 'без',
  'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'ж', 'тогда', 'кто',
  'этот', 'того', 'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь', 'этом',
  'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'были', 'куда', 'зачем', 'всех',
  'никогда', 'можно', 'при', 'наконец', 'два', 'об', 'другой', 'хоть', 'после',
  'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая',
  'много', 'разве', 'три', 'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой',
  'перед', 'иногда', 'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более',
  'всегда', 'конечно', 'всю', 'между', 'наш', 'ваш', 'свой', 'весь', 'всё',
  'также', 'кроме', 'однако', 'поэтому', 'например', 'уважаемые', 'дорогие',
  'пациенты', 'внимание', 'здравствуйте', 'спасибо', 'сегодня', 'сейчас',
  'очень', 'самый', 'которая', 'который', 'которые', 'которое', 'которых',
  'наши', 'ваши', 'свои', 'наша', 'ваша', 'такие', 'таких', 'каждый', 'любой',
  'около', 'примерно', 'далее', 'совершенно', 'наше', 'пройдет', 'будем', 'вас',
  'центр', 'центра', 'услуги', 'услуг', 'цена', 'цены', 'стоимость', 'руб',
  'рублей', 'телефону', 'телефон', 'сайте', 'сайт', 'запись', 'записи',
  'необходимо', 'отметить', 'следует', 'отмечается', 'важно', 'уважаемые',
  'дорогие', 'предлагаем', 'предоставляем', 'https', 'http', 'www',
]);

const WORD_RE = /[а-яёa-z][а-яёa-z-]{2,}/giu;

/** Канцелярские и служебные пары, которые бесполезны как поисковый запрос. */
const STOP_PHRASES = new Set([
  'настоящее время', 'данный момент', 'наши пациенты', 'уважаемые пациенты',
  'медицинских наук', 'кандидат наук', 'данном случае', 'том числе',
  'нашей клинике', 'нашего центра', 'наши услуги', 'вашему вниманию',
]);

/** Абстрактные слова: в паре дают мусорные затравки («настоящее время»). */
const ABSTRACT_WORDS = new Set([
  'время', 'случай', 'вопрос', 'момент', 'число', 'сторона', 'часть', 'вид',
  'форма', 'пример', 'результат', 'процесс', 'проведение', 'осуществление',
  'оказание', 'наличие', 'количество', 'качество', 'уровень', 'основа',
  'рамках', 'целом', 'связи', 'течение', 'области', 'сфере', 'помощью',
]);

/** Личные формы глаголов и причастия — не годятся как часть затравки. */
const VERB_ENDINGS = [
  'ется', 'ются', 'ится', 'атся', 'ешь', 'ишь', 'ете', 'ите',
  'ует', 'уют', 'ает', 'ают', 'яет', 'яют', 'дят',
  'ено', 'ена', 'ены', 'ано', 'ана', 'аны',
];
const VERB_PAST_ENDINGS = ['или', 'ала', 'али', 'ало', 'ила', 'ило', 'ыли'];

/** Основы абстрактных слов: сравниваем по основе, а не по форме. */
const ABSTRACT_STEMS = new Set([...ABSTRACT_WORDS].map((word) => word.slice(0, 5)));

function normalizePhrase(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(word) {
  return normalizePhrase(word).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 5);
}

/** Глагол или причастие: «осуществляется», «ограничено», «проводили». */
function looksVerb(word) {
  const value = String(word || '').replace(/ё/g, 'е');
  if (value.length < 5) return false;
  if (VERB_ENDINGS.some((ending) => value.endsWith(ending))) return true;
  if (value.length >= 6 && VERB_PAST_ENDINGS.some((ending) => value.endsWith(ending))) {
    return true;
  }
  return false;
}

/** Отчества: в паре с именем дают мусорную затравку. */
const NAME_SUFFIXES = ['ович', 'евич', 'овна', 'евна', 'ична'];

function isMeaningful(word) {
  return (
    word.length >= 4 &&
    !STOP_WORDS.has(word) &&
    !ABSTRACT_STEMS.has(word.slice(0, 5)) &&
    !NAME_SUFFIXES.some((ending) => word.endsWith(ending)) &&
    // URL, домены и латинские бренды — не тема текста.
    !/[a-z]{2,}/i.test(word) &&
    !looksVerb(word)
  );
}


/** Похоже ли слово на прилагательное (по окончанию). */
function looksAdjective(word) {
  const value = String(word || '').replace(/ё/g, 'е');
  if (value.length < 4) return false;

  for (const suffix of NOUN_SUFFIXES) {
    if (value.endsWith(suffix)) return false;
  }

  for (const ending of ADJECTIVE_ENDINGS) {
    if (!value.endsWith(ending)) continue;
    const before = value[value.length - ending.length - 1];
    // «заболеваний», «зданий»: окончание прилагательного после гласной —
    // это на самом деле существительное в родительном падеже.
    if (before && VOWEL_LETTER.test(before)) return false;
    return true;
  }

  return false;
}

/** Все слова текста с признаком «значимое» (не служебное). */
function textTokens(text) {
  const tokens = [];
  for (const raw of String(text || '').match(WORD_RE) || []) {
    const word = normalizePhrase(raw);
    if (!word) continue;
    tokens.push({
      word,
      meaningful: isMeaningful(word),
      capitalized: /^[А-ЯЁA-Z]/u.test(raw),
    });
  }
  return tokens;
}

/**
 * Словосочетания из текста: «прилагательное + существительное»
 * и «существительное + существительное».
 * Служебное слово между ними (предлог) допускается.
 */
function extractPhrases(tokens, freq) {
  const phrases = new Map();

  const addPhrase = (a, b, gap, bothCapitalized) => {
    if (a === b) return;
    const adjA = looksAdjective(a);
    const adjB = looksAdjective(b);

    let typeWeight;
    if (adjA && !adjB) typeWeight = 3;
    else if (!adjA && !adjB) typeWeight = 2;
    else if (!adjA && adjB) typeWeight = 1;
    else typeWeight = 0.5;

    let score =
      typeWeight * 10 +
      (freq.get(a) || 1) +
      (freq.get(b) || 1) +
      (a.length + b.length) / 10 +
      (gap === 1 ? 2 : 0);

    // «Тетерников Александр», «Александр Владимирович» — имена, не ключи.
    if (bothCapitalized) score *= 0.1;

    const value = `${a} ${b}`;
    const prev = phrases.get(value);
    if (!prev || prev.score < score) {
      phrases.set(value, { value, score, typeWeight });
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    if (!tokens[i].meaningful) continue;

    for (let gap = 1; gap <= 2; gap += 1) {
      const j = i + gap;
      if (j >= tokens.length) break;
      if (!tokens[j].meaningful) continue;
      // Через одно слово соединяем только если между ними служебное слово.
      if (gap === 2 && tokens[i + 1].meaningful) continue;
      addPhrase(
        tokens[i].word,
        tokens[j].word,
        gap,
        tokens[i].capitalized && tokens[j].capitalized
      );
    }
  }

  return [...phrases.values()].sort((a, b) => b.score - a.score);
}

/**
 * Затравки для запроса. Порядок качества:
 * 1) SEO-ключи пользователя — они точнее всего отражают тему;
 * 2) словосочетания из текста: прил.+сущ. («ультразвуковое исследование»),
 *    сущ.+сущ. («узи ростов»);
 * 3) одиночные значимые слова, если словосочетаний нет.
 *
 * Одиночные общие слова («запись», «стоимость») Вордстат понимает слишком
 * широко и выдаёт нерелевантные запросы, поэтому они идут последними.
 */
function deriveSeeds(text, { seoKeys = [], maxSeeds = 5 } = {}) {
  const seeds = [];
  const seen = new Set();

  const push = (phrase) => {
    const value = normalizePhrase(phrase);
    if (!value) return false;
    if (value.split(' ').length > 3) return false;
    if (STOP_PHRASES.has(value)) return false;
    if (seen.has(value)) return false;
    seen.add(value);
    seeds.push(value);
    return seeds.length >= maxSeeds;
  };

  for (const key of seoKeys) {
    if (push(key)) return seeds;
  }

  const tokens = textTokens(text);
  const freq = new Map();
  for (const token of tokens) {
    if (!token.meaningful) continue;
    freq.set(token.word, (freq.get(token.word) || 0) + 1);
  }

  for (const item of extractPhrases(tokens, freq)) {
    if (push(item.value)) return seeds;
  }

  const rankedWords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([word]) => word);
  for (const word of rankedWords) {
    if (push(word)) return seeds;
  }

  return seeds;
}

/** Словарь основ слов текста и SEO-ключей: по нему отсекаем нерелевантное. */
function buildVocabulary(text, extra = []) {
  const vocab = new Set();
  const add = (value) => {
    for (const word of String(value || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      const value2 = stem(word);
      if (value2.length >= 3) vocab.add(value2);
    }
  };

  add(text);
  for (const phrase of extra) add(phrase);
  return vocab;
}

/** Основы значимых слов фразы (служебные и короткие отбрасываются). */
function phraseStems(phrase) {
  const result = [];
  for (const word of String(phrase || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 3 || STOP_WORDS.has(word)) continue;
    const value = stem(word);
    if (value.length >= 3) result.push(value);
  }
  return result;
}

/**
 * Отсекает мусор: низкую частотность, слишком длинные фразы
 * и фразы без слов из исходного текста.
 *
 * Уровни:
 * - strict — все значимые слова фразы есть в тексте;
 * - near — хотя бы половина значимых слов из текста (расширения вроде
 *   «узи ростов цены», где «цены» в тексте нет);
 * - loose — хотя бы одно слово из текста. Используется только как
 *   последний резерв, если строгих совпадений совсем нет.
 */
function filterByVocabulary(items, vocab, minCount = MIN_PHRASE_COUNT) {
  const strict = [];
  const near = [];
  const loose = [];

  for (const item of items) {
    if (!item.count || item.count < minCount) continue;
    const phrase = String(item.phrase || '').trim();
    const words = phrase.split(/\s+/).filter(Boolean);
    if (words.length < 1 || words.length > MAX_PHRASE_WORDS) continue;
    // Одно общее слово — это не ключ, а вся база Вордстата.
    if (words.length === 1 && item.count > MAX_BROAD_TOTAL) continue;
    // Латиница и цифры — обычно бренды, модели и артикулы, а не тема текста.
    if (/[a-z]{2,}/i.test(phrase) || /\d/.test(phrase)) continue;

    const stems = phraseStems(item.phrase);
    if (!stems.length) continue;

    const known = stems.filter((value) => vocab.has(value)).length;
    if (known === stems.length) strict.push(item);
    else if (known * 2 >= stems.length) near.push(item);
    else if (known > 0) loose.push(item);
  }

  if (strict.length >= 3) return strict;
  if (strict.length + near.length >= 3) return [...strict, ...near];
  return [...strict, ...near, ...loose];
}

/**
 * Ответ API: { totalCount, results: [{phrase, count}], associations }.
 * Берём только results: associations для общих слов содержат мусор
 * («около», «далее», «все пройдет»).
 */
function normalizeList(payload, key) {
  const list = payload?.[key];
  if (!Array.isArray(list)) return [];

  const items = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const phrase = String(
      entry.phrase || entry.query || entry.text || entry.request || ''
    ).trim();
    const rawCount = entry.count ?? entry.frequency ?? entry.shows ?? entry.impressions ?? 0;
    const count = Number.parseInt(String(rawCount).replace(/[^\d-]/g, ''), 10);
    if (!phrase) continue;
    items.push({ phrase, count: Number.isFinite(count) ? count : 0 });
  }
  return items;
}

function normalizeItems(payload) {
  const merged = new Map();
  for (const key of ['results', 'topRequests', 'items', 'phrases']) {
    for (const item of normalizeList(payload, key)) {
      const id = item.phrase.toLowerCase();
      const prev = merged.get(id);
      if (!prev || item.count > prev.count) merged.set(id, item);
    }
  }
  return [...merged.values()];
}

/** Оставляем только запросы, связанные с затравкой по основе слова. */
function filterRelevant(items, seed) {
  const seedStems = new Set(
    seed
      .split(/\s+/)
      .map(stem)
      .filter((item) => item.length >= 3)
  );
  if (!seedStems.size) return items;

  return items.filter((item) => {
    const stems = item.phrase
      .split(/[^\p{L}\p{N}]+/u)
      .map(stem)
      .filter(Boolean);
    return stems.some((value) => seedStems.has(value));
  });
}

/**
 * Точное соответствие Вордстата: фраза в кавычках ищется целиком,
 * а не как набор отдельных слов. Оператор `!"..."` API не принимает
 * (400 Invalid query), поэтому используем кавычки.
 */
function exactQuery(phrase) {
  const clean = normalizePhrase(phrase);
  return clean ? `"${clean}"` : '';
}

function mapStatus(status, payload) {
  const apiCode = payload?.code;
  const description = String(payload?.message || '');

  if (status === 401 || apiCode === 16) {
    return new HttpError(400, 'WORDSTAT_AUTH', MESSAGES.BAD_KEY, { status, apiCode });
  }
  if (status === 403 || apiCode === 7) {
    return new HttpError(400, 'WORDSTAT_NO_ACCESS', MESSAGES.NO_ACCESS, { status, apiCode });
  }
  if (status === 429 || apiCode === 8) {
    return new HttpError(429, 'WORDSTAT_RATE_LIMIT', MESSAGES.RATE_LIMIT, { status, apiCode });
  }
  const suffix = description ? `: ${description.slice(0, 200)}` : '';
  return new HttpError(502, 'WORDSTAT_API', `Вордстат вернул ошибку${suffix}`, { status, apiCode });
}

function createWordstatService(config, logger) {
  const base = config.yandexWordstatBaseUrl.replace(/\/$/, '');
  const cache = new Map();
  const counters = new Map();

  const configured = Boolean(config.yandexWordstatKey && config.yandexWordstatFolderId);

  function cacheGet(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    return entry.value;
  }

  function cacheSet(key, value) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  }

  /** Небольшой лимит на сессию, чтобы не сжечь квоту аккаунта. */
  function consume(sessionKey, limit = 30) {
    const today = new Date().toISOString().slice(0, 10);
    const key = `${sessionKey}:${today}`;
    const used = counters.get(key) || 0;
    if (used >= limit) {
      throw new HttpError(
        429,
        'WORDSTAT_LIMIT',
        `Лимит подборов ключей на сегодня — ${limit}. Попробуйте завтра`,
        { limit, used }
      );
    }
    counters.set(key, used + 1);
    return { used: used + 1, limit };
  }

  async function topRequests({ phrase, limit = 20, exact = false }) {
    const clean = normalizePhrase(phrase);
    if (!clean) throw badRequest('VALIDATION', MESSAGES.EMPTY);
    // Ограничение API — 400 символов в phrase.
    if (clean.length > 400) {
      throw badRequest('VALIDATION', 'Фраза для Вордстата длиннее 400 символов');
    }

    const query = exact ? exactQuery(clean) : clean;
    const numPhrases = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const cacheKey = `${exact ? 'exact:' : 'wide:'}${clean}|${numPhrases}|${config.yandexWordstatRegion}`;
    const cached = cacheGet(cacheKey);
    if (cached) return { ...cached, cached: true };

    if (!config.yandexWordstatKey) {
      throw new HttpError(400, 'WORDSTAT_NO_KEY', MESSAGES.NO_KEY);
    }
    if (!config.yandexWordstatFolderId) {
      throw new HttpError(400, 'WORDSTAT_NO_FOLDER', MESSAGES.NO_FOLDER);
    }

    let response;
    try {
      response = await fetch(`${base}/v2/wordstat/topRequests`, {
        method: 'POST',
        headers: {
          Authorization: `Api-Key ${config.yandexWordstatKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          folderId: config.yandexWordstatFolderId,
          phrase: query,
          regions: config.yandexWordstatRegion ? [String(config.yandexWordstatRegion)] : undefined,
          devices: ['DEVICE_ALL'],
          numPhrases,
        }),
        signal: AbortSignal.timeout(config.yandexWordstatTimeoutMs),
      });
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        logger.warn('wordstat timeout', { phrase: clean });
        throw new HttpError(504, 'WORDSTAT_TIMEOUT', MESSAGES.TIMEOUT);
      }
      logger.warn('wordstat network error', { phrase: clean, reason: error.message });
      throw new HttpError(502, 'WORDSTAT_NETWORK', MESSAGES.NETWORK);
    }

    const raw = await response.text();
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      logger.warn('wordstat api error', {
        phrase: clean,
        status: response.status,
        apiCode: payload?.code,
      });
      throw mapStatus(response.status, payload);
    }

    const items = normalizeItems(payload);
    const totalCount =
      Number.parseInt(String(payload?.totalCount ?? payload?.total ?? '0').replace(/[^\d-]/g, ''), 10) ||
      0;

    const value = { phrase: clean, items, totalCount, region: config.yandexWordstatRegion };
    cacheSet(cacheKey, value);

    logger.info('wordstat ok', { phrase: clean, items: items.length, numPhrases, totalCount });
    return { ...value, cached: false };
  }

  /**
   * Подбор ключей по тексту.
   *
   * 1. Затравки — словосочетания из текста (прил.+сущ., сущ.+сущ.), а не
   *    одиночные слова.
   * 2. Каждая затравка ищется в точном соответствии — фраза в кавычках,
   *    поэтому Вордстат не выдаёт всю базу по одному общему слову.
   * 3. Результаты фильтруются по словарю исходного текста и минимальной
   *    частотности: фраза без слов из текста или с count < MIN_PHRASE_COUNT
   *    отбрасывается.
   *
   * Если точная фраза даёт мало «дочерних» запросов, делаем один широкий
   * запрос по той же затравке и фильтруем его строже.
   */
  async function suggest({ text, seoKeys = [], limit = 20, sessionKey }) {
    const candidates = deriveSeeds(text, { seoKeys });
    if (!candidates.length) {
      throw badRequest('WORDSTAT_EMPTY_TEXT', MESSAGES.EMPTY);
    }

    consume(sessionKey || 'anon', 30);

    const maxItems = Math.min(Math.max(Number(limit) || 20, 1), 50);
    const perSeed = Math.min(Math.max(maxItems + 5, 15), 50);
    const vocabulary = buildVocabulary(text, seoKeys);
    const merged = new Map();
    const usedSeeds = [];
    let cached = true;
    let calls = 0;
    let lastError = null;

    const collect = (items) => {
      let added = 0;
      for (const item of filterByVocabulary(items, vocabulary)) {
        const key = normalizePhrase(item.phrase);
        if (!key) continue;
        const prev = merged.get(key);
        if (!prev) added += 1;
        if (!prev || item.count > prev.count) {
          merged.set(key, { phrase: item.phrase.trim(), count: item.count });
        }
      }
      return added;
    };

    const run = async (seed, exact) => {
      calls += 1;
      const result = await topRequests({ phrase: seed, limit: perSeed, exact });
      if (!result.cached) cached = false;

      // Общее одиночное слово: Вордстат выдаёт миллионы нерелевантных запросов.
      if (!seed.includes(' ') && result.totalCount > MAX_BROAD_TOTAL) {
        logger.info('wordstat seed skipped as too broad', {
          seed,
          totalCount: result.totalCount,
        });
        return 0;
      }

      return collect(result.items);
    };

    for (const seed of candidates) {
      if (calls >= MAX_API_CALLS || merged.size >= maxItems) break;

      try {
        const added = await run(seed, true);
        usedSeeds.push(seed);

        // Точная фраза в кавычках даёт мало вложенных запросов —
        // добираем широкой выдачей, но фильтруем её по словам текста.
        if (added < 4 && calls < MAX_API_CALLS && merged.size < maxItems) {
          await run(seed, false);
        }
      } catch (error) {
        lastError = error;
        logger.warn('wordstat seed failed', { seed, code: error.code, reason: error.message });
      }
    }

    if (merged.size === 0) {
      throw lastError || badRequest('WORDSTAT_EMPTY', MESSAGES.EMPTY);
    }

    const items = [...merged.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, maxItems);

    return { seeds: usedSeeds, items, cached };
  }

  return {
    configured,
    topRequests,
    suggest,
    deriveSeeds,
  };
}

module.exports = {
  createWordstatService,
  deriveSeeds,
  extractPhrases,
  buildVocabulary,
  filterByVocabulary,
  looksAdjective,
  normalizeItems,
  filterRelevant,
  exactQuery,
  MESSAGES,
};
