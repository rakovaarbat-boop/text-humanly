'use strict';

/**
 * Отчёт по SEO-ключам: сколько раз встречается каждый ключ
 * и какая плотность в тексте.
 *
 * Кроме точного вхождения учитываем словоформы: «консультация врача»
 * и «консультацию врача» считаются одним ключом. Для этого сравниваем
 * основы слов (первые символы), а не полные формы.
 */

const STOP_WORDS = new Set([
  'для', 'или', 'при', 'без', 'что', 'как', 'это', 'все', 'его', 'она', 'они',
  'под', 'над', 'про', 'через', 'между', 'после', 'перед', 'около', 'более',
  'менее', 'очень', 'также', 'только', 'уже', 'ещё', 'еще', 'где', 'когда',
  'если', 'чтобы', 'этот', 'эта', 'эти', 'есть', 'был', 'была', 'были', 'будет',
]);

function stem(word) {
  return String(word || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 5);
}

function keyStems(key) {
  return String(key || '')
    .toLowerCase()
    .split(/[\s,;]+/)
    .map(stem)
    .filter((item) => item.length >= 3 && !STOP_WORDS.has(item));
}

function textStems(text) {
  const set = new Set();
  for (const word of String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    const value = stem(word);
    if (value.length >= 3) set.add(value);
  }
  return set;
}

function countExact(haystackLower, needleLower) {
  if (!needleLower) return 0;
  let count = 0;
  let index = haystackLower.indexOf(needleLower);
  while (index !== -1) {
    count += 1;
    index = haystackLower.indexOf(needleLower, index + needleLower.length);
  }
  return count;
}

function buildSeoReport(keys, text) {
  const source = String(text || '');
  const lower = source.toLowerCase();
  const words = source.split(/\s+/).filter(Boolean).length || 1;
  const stems = textStems(source);

  const items = (keys || []).map((key) => {
    const normalized = key.toLowerCase();
    const exact = countExact(lower, normalized);
    const parts = keyStems(key);
    const partial = exact === 0 && parts.length > 0 && parts.every((part) => stems.has(part));
    const count = exact > 0 ? exact : partial ? 1 : 0;

    return {
      key,
      count,
      exact,
      partial,
      density: Math.round(((count * normalized.split(/\s+/).length) / words) * 10000) / 100,
      present: count > 0,
    };
  });

  return {
    keys: items,
    used: items.filter((item) => item.present).length,
    total: items.length,
    status: items.every((item) => item.present) ? 'ok' : 'warning',
  };
}

module.exports = { buildSeoReport };
