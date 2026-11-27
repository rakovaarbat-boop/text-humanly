import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Button } from './ui.jsx';
import { checkUniqueness } from '../api.js';
import { ru } from '../i18n/ru.js';

const ERROR_TITLES = {
  TEXT_RU_NO_KEY: ru.uniq.noKey,
  TEXT_RU_101: ru.uniq.badKey,
  TEXT_RU_102: ru.uniq.noBalance,
  TEXT_RU_TIMEOUT: ru.uniq.timeout,
  TEXT_RU_NETWORK: ru.uniq.network,
};

export default function UniquenessWidget({ versionId, initial }) {
  const [state, setState] = useState({
    status: initial?.status === 'done' ? 'done' : 'idle',
    seconds: 0,
    percent: initial?.percent ?? null,
    sources: [],
    error: null,
  });
  const timerRef = useRef(null);

  useEffect(() => {
    if (state.status !== 'loading') {
      clearInterval(timerRef.current);
      return undefined;
    }
    timerRef.current = setInterval(() => {
      setState((prev) => ({ ...prev, seconds: Math.min(50, prev.seconds + 1) }));
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [state.status]);

  const run = async () => {
    if (!versionId) return;
    setState({ status: 'loading', seconds: 0, percent: null, sources: [], error: null });
    try {
      const { uniqueness } = await checkUniqueness(versionId);
      setState({
        status: 'done',
        seconds: 0,
        percent: uniqueness.percent,
        sources: uniqueness.sources || [],
        error: null,
      });
    } catch (error) {
      setState({
        status: 'error',
        seconds: 0,
        percent: null,
        sources: [],
        error: {
          code: error.code,
          message: ERROR_TITLES[error.code] || error.message || ru.uniq.apiError,
          details: error.details,
        },
      });
    }
  };

  if (!versionId) {
    return (
      <div className="uniq">
        <Button variant="secondary" icon="searchCheck" disabled>
          {ru.uniq.check}
        </Button>
        <p className="text-small">Сначала перепишите текст — проверять нужно результат.</p>
      </div>
    );
  }

  if (state.status === 'loading') {
    return (
      <div className="uniq">
        <div className="progress-head">
          <span className="progress-label" aria-live="polite">
            <span className="spin" aria-hidden="true" style={{ marginRight: 8 }} />
            {ru.uniq.loading.replace('{s}', state.seconds)}
          </span>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${(state.seconds / 50) * 100}%` }} />
        </div>
        <p className="text-small">{ru.uniq.hint}</p>
      </div>
    );
  }

  if (state.status === 'error') {
    const tone = state.error.code === 'TEXT_RU_102' || state.error.code === 'TEXT_RU_NO_KEY'
      ? 'warning'
      : 'error';

    return (
      <div className={`banner banner--${tone}`} role="alert">
        <span className="banner__icon">
          <Icon name="alert" size={20} />
        </span>
        <div className="banner__body">
          <div className="banner__title">{state.error.message}</div>
          {state.error.details ? (
            <details>
              <summary>{ru.uniq.details}</summary>
              <div className="banner__text">
                <code>{JSON.stringify(state.error.details)}</code>
              </div>
            </details>
          ) : null}
        </div>
        <div className="banner__action">
          <Button size="sm" onClick={run}>
            {ru.editor.retry}
          </Button>
        </div>
      </div>
    );
  }

  if (state.status === 'idle') {
    return (
      <div className="uniq">
        <Button variant="secondary" icon="searchCheck" onClick={run}>
          {ru.uniq.check}
        </Button>
        <p className="text-small">{ru.uniq.hint}</p>
      </div>
    );
  }

  const percent = Number(state.percent ?? 0);
  const tone = percent >= 80 ? 'ok' : percent >= 50 ? 'warn' : 'danger';

  return (
    <div className="uniq">
      <div className="uniq__result">
        <span className="uniq__value">{percent.toFixed(1)}%</span>
        <span className="text-small">{ru.uniq.result}</span>
      </div>
      <div className="uniq__scale">
        <div
          className={`uniq__fill uniq__fill--${tone === 'ok' ? '' : tone}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      {state.sources.length ? (
        <div>
          <div className="text-caption" style={{ marginBottom: 4 }}>
            {ru.uniq.sources}
          </div>
          <ul className="uniq__sources">
            {state.sources.slice(0, 5).map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer noopener">
                  {source.url.replace(/^https?:\/\//, '')}
                </a>
                <span>{Number(source.similarityPercent).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-small">Совпадений не найдено — текст уникален.</p>
      )}
      <Button variant="ghost" size="sm" onClick={run}>
        <Icon name="refresh" size={16} />
        {ru.editor.again}
      </Button>
    </div>
  );
}
