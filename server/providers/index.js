'use strict';

const { createOpenAiProvider } = require('./openaiProvider.js');
const { createGigaChatProvider } = require('./gigaChatProvider.js');
const mockProvider = require('./mockProvider.js');

/**
 * Выбор провайдера: явный LLM_PROVIDER, иначе GigaChat при наличии ключа,
 * затем OpenAI, иначе mock.
 */
function createProviderRegistry(config, logger) {
  const providers = {
    mock: mockProvider,
    gigachat: createGigaChatProvider(config, logger),
  };

  if (config.openaiApiKey) {
    providers.openai = createOpenAiProvider(config);
  }

  const gigachatReady = Boolean(config.gigaChatCredentials);

  let active = config.llmProvider;
  if (!active) {
    active = gigachatReady ? 'gigachat' : config.openaiApiKey ? 'openai' : 'mock';
  }

  if (!providers[active]) {
    logger.warn('provider unavailable, fallback to mock', { requested: active });
    active = 'mock';
  } else if (active === 'gigachat' && !gigachatReady) {
    logger.warn('GIGACHAT_API_KEY не задан — переключаюсь на mock', { requested: active });
    active = 'mock';
  }

  return {
    get active() {
      return active;
    },
    available: Object.keys(providers),
    gigachatReady,
    resolve(name) {
      return providers[name] || providers[active] || mockProvider;
    },
  };
}

module.exports = { createProviderRegistry };
