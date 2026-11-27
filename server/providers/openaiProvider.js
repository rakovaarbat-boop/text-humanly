'use strict';

const { buildPrompt, stripMarkdown } = require('./prompt.js');

/**
 * OpenAI-совместимый провайдер (OpenAI, совместимые шлюзы).
 * Вызывается только с сервера, ключ не покидает процесс.
 */
function createOpenAiProvider(config) {
  return {
    name: 'openai',
    async rewrite({ text, style, styleId, tone, seoKeys = [], mode = 'rewrite', signal, onProgress }) {
      const { system, user, promptVersion } = buildPrompt({
        text,
        style: style || { id: styleId },
        tone,
        seoKeys,
        mode,
      });

      onProgress?.({ percent: 15, processed: 0 });

      const response = await fetch(`${config.openaiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: config.openaiModel,
          temperature: 0.4,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal,
      });

      onProgress?.({ percent: 70, processed: 0 });

      if (!response.ok) {
        const status = response.status;
        const error = new Error(`Провайдер ответил ${status}`);
        error.code = status === 401 ? 'LLM_AUTH' : 'LLM_ERROR';
        throw error;
      }

      const payload = await response.json();
      const result = stripMarkdown(payload?.choices?.[0]?.message?.content || '');
      if (!result) {
        const error = new Error('Провайдер вернул пустой ответ');
        error.code = 'LLM_EMPTY';
        throw error;
      }

      onProgress?.({ percent: 100, processed: text.length });

      return {
        text: result,
        model: payload.model || config.openaiModel,
        promptVersion,
        seoKeys,
      };
    },
  };
}

module.exports = { createOpenAiProvider };
