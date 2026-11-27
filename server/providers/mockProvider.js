'use strict';

const { humanize, PROMPT_VERSION } = require('./prompt.js');

/**
 * Mock-провайдер: работает без ключей, чтобы демо и тесты
 * не зависели от внешнего API. Реально переписывает текст
 * по правилам «очеловечивания».
 */
async function rewrite({ text, style, styleId, seoKeys = [], onProgress }) {
  const steps = 10;
  for (let i = 1; i <= steps; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    onProgress?.({
      percent: Math.round((i / steps) * 100),
      processed: Math.round((text.length * i) / steps),
    });
  }

  const result = humanize({ text, styleId: style?.id || styleId });

  return {
    text: result,
    model: `mock:${style?.id || styleId || 'default'}`,
    promptVersion: PROMPT_VERSION,
    seoKeys,
  };
}

module.exports = { name: 'mock', rewrite };
