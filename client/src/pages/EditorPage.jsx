import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEMO_TEXT,
  cancelJob,
  createDocument,
  downloadVersion,
  getFacts,
  getStyles,
  getVersion,
  listVersions,
  rollbackVersion,
  saveVersion,
  startRewrite,
  suggestSeoKeys,
  uploadDocument,
  waitForJob,
} from '../api.js';
import { ru } from '../i18n/ru.js';
import { countChars, formatNumber } from '../lib/text.js';
import { Banner, Button, EmptyState, ProgressBar, Tabs, useToast } from '../components/ui.jsx';
import StylePicker from '../components/StylePicker.jsx';
import Dropzone from '../components/Dropzone.jsx';
import DiffView from '../components/DiffView.jsx';
import FactCheckPanel from '../components/FactCheckPanel.jsx';
import UniquenessWidget from '../components/UniquenessWidget.jsx';
import { EditorIllustration } from '../components/Illustration.jsx';
import Icon from '../components/Icon.jsx';

const MAX_CHARS = 50000;
const DRAFT_KEY = 'text-humanly:draft';

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function EditorPage({ limit, onLimitChange, navigate }) {
  const toast = useToast();
  const draft = useRef(loadDraft());
  const abortRef = useRef(null);
  const docRef = useRef(null);
  const saveTimer = useRef(null);
  const resultRef = useRef(null);

  const [styles, setStyles] = useState([]);
  const [text, setText] = useState(draft.current?.text || '');
  const [styleId, setStyleId] = useState(draft.current?.styleId || '');
  const [seoInput, setSeoInput] = useState(draft.current?.seoInput || '');
  const [consent, setConsent] = useState(Boolean(draft.current?.consent));

  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);

  const [version, setVersion] = useState(null);
  const [facts, setFacts] = useState(null);
  const [seoReport, setSeoReport] = useState(null);
  const [edited, setEdited] = useState('');
  const [versions, setVersions] = useState([]);
  const [tab, setTab] = useState('result');

  const [keyIdeas, setKeyIdeas] = useState([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [keysError, setKeysError] = useState(null);

  const chars = countChars(text);
  const overLimit = chars > MAX_CHARS;
  // Безлимит: сервер отдаёт total = null. Сравнение used >= null даёт true,
  // поэтому безлимит проверяем отдельно, а не только по total.
  const unlimited = Boolean(limit.unlimited) || limit.total === null;
  const limitReached = !unlimited && limit.used >= limit.total;
  const hasResult = Boolean(version);

  const seoKeys = useMemo(
    () =>
      seoInput
        .split(/[,;\n]/)
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 20),
    [seoInput]
  );

  /* ---------- Подбор ключей через Вордстат ---------- */
  const addSeoKey = useCallback(
    (phrase) => {
      const value = String(phrase || '').trim();
      if (!value) return;
      const normalized = value.toLowerCase();
      if (seoKeys.includes(normalized)) {
        toast('Этот ключ уже добавлен');
        return;
      }
      if (seoKeys.length >= 20) {
        toast('Достигнут лимит 20 ключей');
        return;
      }
      setSeoInput((prev) => {
        const base = prev.trim().replace(/[,;\s]+$/, '');
        return base ? `${base}, ${value}` : value;
      });
    },
    [seoKeys, toast]
  );

  const pickKeys = useCallback(async () => {
    if (keysLoading) return;
    setKeysLoading(true);
    setKeysError(null);
    try {
      const response = await suggestSeoKeys({ text, seoKeys, limit: 20 });
      setKeyIdeas(response.items || []);
      if (!response.items?.length) {
        setKeysError('Вордстат не вернул частотных запросов. Попробуйте другой текст');
      }
    } catch (err) {
      setKeyIdeas([]);
      setKeysError(err.message || 'Не удалось подобрать ключи');
    } finally {
      setKeysLoading(false);
    }
  }, [keysLoading, text, seoKeys]);

  /* ---------- Стили с сервера ---------- */
  useEffect(() => {
    getStyles()
      .then(({ styles: list }) => {
        setStyles(list);
        setStyleId((prev) => prev || list[0]?.id || '');
      })
      .catch(() => toast('Не удалось загрузить стили'));
  }, [toast]);

  /* ---------- Черновик ---------- */
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, styleId, seoInput, consent }));
    } catch {
      /* приватный режим */
    }
  }, [text, styleId, seoInput, consent]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /* ---------- Секундомер ---------- */
  useEffect(() => {
    if (status !== 'loading') return undefined;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);

  const disabledReason = useMemo(() => {
    if (status === 'loading') return 'Идёт генерация';
    if (!text.trim()) return 'Вставьте текст';
    if (overLimit) return `Текст длиннее ${formatNumber(MAX_CHARS)} знаков`;
    if (!styleId) return 'Выберите стиль';
    if (!consent) return 'Нужно согласие на отправку текста в облачную LLM';
    if (limitReached) return ru.limit.exceeded.replace('{limit}', limit.total);
    return '';
  }, [status, text, overLimit, styleId, consent, limitReached, limit.total, unlimited]);

  const canRun = !disabledReason;

  /* ---------- Основной сценарий ---------- */
  const run = useCallback(
    async (mode = 'rewrite') => {
      if (!canRun) return;
      abortRef.current = new AbortController();
      setStatus('loading');
      setError(null);
      setProgress(0);
      setProcessed(0);
      setTab('result');

      try {
        let docId = docRef.current?.id;
        const docText = docRef.current?.sourceText;

        if (!docId || docText !== text) {
          const created = await createDocument({ text, seoKeys });
          docRef.current = created.document;
          docId = created.document.id;
          setVersions([]);
        }

        const { job, limit: nextLimit } = await startRewrite(docId, { styleId, mode, seoKeys });
        if (nextLimit) onLimitChange?.(nextLimit);

        const finished = await waitForJob(job.id, {
          signal: abortRef.current.signal,
          onProgress: (payload) => {
            setProgress(payload.progress || 0);
            setProcessed(payload.processed || 0);
          },
        });

        if (finished.status === 'failed') {
          setStatus(finished.errorCode === 'TIMEOUT' ? 'error' : 'error');
          setError({
            code: finished.errorCode,
            message: finished.errorMessage || ru.errors.generic,
          });
          return;
        }

        const [{ version: created }, factsResponse, versionsResponse] = await Promise.all([
          getVersion(finished.versionId),
          getFacts(finished.versionId).catch(() => ({ report: null })),
          listVersions(docId).catch(() => ({ versions: [] })),
        ]);

        setVersion(created);
        setEdited(created.resultText);
        setFacts(factsResponse.report);
        setSeoReport(created.seoReport);
        setVersions(versionsResponse.versions || []);
        setStatus('success');

        if (window.matchMedia('(max-width: 767px)').matches) {
          requestAnimationFrame(() =>
            resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          );
        }
      } catch (err) {
        if (err.code === 'CANCELLED') {
          setStatus('idle');
          return;
        }
        if (err.code === 'LIMIT_EXCEEDED') {
          setStatus('limit');
          setError(err);
          if (err.details) onLimitChange?.({ ...limit, used: err.details.used ?? limit.used });
          return;
        }
        setStatus('error');
        setError(err);
      }
    },
    [canRun, text, styleId, seoKeys, onLimitChange, limit]
  );

  const stop = async () => {
    abortRef.current?.abort();
    setStatus('idle');
    toast('Генерация отменена');
  };

  /* ---------- Автосохранение правок ---------- */
  const onEdit = (value) => {
    setEdited(value);
    if (!version) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveVersion(version.id, value)
        .then(() => toast(ru.editor.draftSaved))
        .catch(() => toast('Не удалось сохранить правку'));
    }, 1200);
  };

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  /* ---------- Действия ---------- */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(edited);
      toast(ru.editor.copied);
    } catch {
      toast('Не удалось скопировать. Выделите текст и нажмите Ctrl+C');
    }
  };

  const download = async () => {
    if (!version) return;
    try {
      await downloadVersion(version.id, 'docx');
      toast('Файл .docx скачан');
    } catch (err) {
      toast(err.message || 'Не удалось скачать файл');
    }
  };

  const rollback = async () => {
    if (!version) return;
    const previous = versions.find((item) => item.number < version.number);
    if (!previous) {
      toast('Это первая версия — откатывать некуда');
      return;
    }
    try {
      const { version: restored } = await rollbackVersion(previous.id);
      setVersion(restored);
      setEdited(restored.resultText);
      const factsResponse = await getFacts(restored.id).catch(() => ({ report: null }));
      setFacts(factsResponse.report);
      toast(`Откатились к версии ${restored.number}`);
    } catch (err) {
      toast(err.message || 'Не удалось откатить версию');
    }
  };

  const onFile = async (file) => {
    setStatus('loading');
    setProgress(5);
    try {
      const { document } = await uploadDocument({ file, seoKeys });
      docRef.current = document;
      setText(document.sourceText);
      setVersions([]);
      setVersion(null);
      toast(`Файл прочитан: ${formatNumber(document.charCount)} знаков`);
    } catch (err) {
      toast(err.message || 'Не удалось прочитать файл');
    } finally {
      setStatus('idle');
      setProgress(0);
    }
  };

  const factsBadge = facts?.status === 'warning' ? facts.total - facts.found : null;

  return (
    <>
      <div className="page-head">
        <h1>Переписать текст</h1>
        <p>
          Вставьте текст, выберите стиль и SEO-ключи — получите «человеческую» версию. Факты,
          имена и цифры проверяются отдельно и не теряются.
        </p>
      </div>

      <div className="editor">
        {/* ---------- Ввод ---------- */}
        <div className="editor__col">
          <section className="card" aria-labelledby="input-title">
            <div className="card-head">
              <h2 id="input-title">{ru.editor.title}</h2>
              <span className="text-small num">
                {formatNumber(chars)} / {formatNumber(MAX_CHARS)}
              </span>
            </div>

            <label className="sr-only" htmlFor="source-text">
              Исходный текст
            </label>
            <textarea
              id="source-text"
              className="field field--area"
              placeholder={ru.editor.placeholder}
              value={text}
              disabled={status === 'loading'}
              onChange={(event) => setText(event.target.value)}
            />

            <div className="field-hint">
              <span>
                {chars === 0
                  ? 'Только русский язык'
                  : overLimit
                    ? 'Текст длиннее лимита — сократите или разбейте на части'
                    : `Осталось ${formatNumber(MAX_CHARS - chars)} знаков`}
              </span>
              {chars > 0 ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setText(DEMO_TEXT)}
                  disabled={status === 'loading'}
                >
                  Вставить пример
                </button>
              ) : null}
            </div>

            <Dropzone
              disabled={status === 'loading'}
              label={ru.editor.dropzone}
              linkLabel={ru.editor.dropzoneLink}
              hint={ru.editor.dropzoneHint}
              onFile={onFile}
              onError={(message) => toast(message)}
            />
          </section>

          <section className="card" aria-labelledby="style-title">
            <div className="card-head">
              <h2 id="style-title">{ru.editor.styleLabel}</h2>
            </div>

            <StylePicker
              styles={styles}
              value={styleId}
              onChange={setStyleId}
              disabled={status === 'loading'}
            />

            <div style={{ marginTop: '24px' }}>
              <label className="field-label" htmlFor="seo-keys">
                SEO-ключи
              </label>
              <div className="seo-row">
                <input
                  id="seo-keys"
                  className="field"
                  value={seoInput}
                  onChange={(event) => setSeoInput(event.target.value)}
                  disabled={status === 'loading'}
                  placeholder="узи ростов, прием врача, скидка на узи"
                  aria-describedby="seo-hint"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={pickKeys}
                  loading={keysLoading}
                  disabled={status === 'loading' || keysLoading || (!text.trim() && !seoKeys.length)}
                  title={
                    !text.trim() && !seoKeys.length
                      ? 'Вставьте текст, чтобы подобрать ключи'
                      : 'Найти частотные запросы в Яндекс Вордстате'
                  }
                >
                  {keysLoading ? 'Подбираем…' : 'Подобрать ключи'}
                </Button>
              </div>
              <div className="field-hint" id="seo-hint">
                <span>Через запятую, до 20 ключей. Передаются в промпт модели.</span>
                <span className="num">{seoKeys.length}/20</span>
              </div>

              {keysError ? (
                <p className="field-error" role="alert">
                  {keysError}
                </p>
              ) : null}

              {keyIdeas.length > 0 ? (
                <div className="key-ideas">
                  <div className="key-ideas__head">
                    <span>Частотные запросы</span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setKeyIdeas([])}
                    >
                      Скрыть
                    </button>
                  </div>
                  <div className="tag-cloud">
                    {keyIdeas.map((item) => {
                      const added = seoKeys.includes(item.phrase.trim().toLowerCase());
                      return (
                        <button
                          key={item.phrase}
                          type="button"
                          className={`tag${added ? ' tag--added' : ''}`}
                          onClick={() => addSeoKey(item.phrase)}
                          disabled={added}
                          title={
                            added
                              ? 'Ключ уже добавлен'
                              : `Добавить «${item.phrase}» в SEO-ключи`
                          }
                        >
                          <span>{item.phrase}</span>
                          <span className="tag__count">
                            {formatNumber(item.count)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <label className="checkbox">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
                disabled={status === 'loading'}
              />
              <span>
                {ru.editor.consent}.{' '}
                <a href="#/privacy" onClick={() => navigate('/privacy')}>
                  {ru.editor.consentLink}
                </a>
              </span>
            </label>

            <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <Button
                variant="primary"
                block
                loading={status === 'loading'}
                onClick={() => run('rewrite')}
                disabled={!canRun}
                title={disabledReason || undefined}
              >
                {status === 'loading' ? ru.editor.submitLoading : ru.editor.submit}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => run('proofread')}
                disabled={!canRun}
                title={disabledReason || undefined}
              >
                {ru.editor.proofread}
              </Button>
            </div>
          </section>
        </div>

        {/* ---------- Результат ---------- */}
        <div className="editor__col" ref={resultRef}>
          <section className="card" aria-labelledby="result-title">
            <div className="card-head">
              <h2 id="result-title">Результат</h2>
              {hasResult ? (
                <span className="text-small">{ru.editor.version.replace('{n}', String(version.number))}</span>
              ) : null}
            </div>

            <Tabs
              label="Разделы результата"
              value={tab}
              onChange={setTab}
              items={[
                { id: 'result', label: ru.tabs.result },
                { id: 'diff', label: ru.tabs.diff },
                { id: 'facts', label: ru.tabs.facts, badge: factsBadge },
              ]}
            />

            <div style={{ marginTop: '16px' }}>
              {status === 'loading' ? (
                <div>
                  <ProgressBar
                    value={progress}
                    label={`${ru.editor.generating} ${seconds} с`}
                    right={
                      <Button variant="ghost" size="sm" onClick={stop}>
                        {ru.editor.cancel}
                      </Button>
                    }
                  />
                  {chars > 5000 ? (
                    <p className="text-small" style={{ marginTop: '12px' }}>
                      {ru.states.partial
                        .replace('{done}', formatNumber(processed))
                        .replace('{total}', formatNumber(chars))}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {status === 'error' && error ? (
                <Banner
                  tone="error"
                  title={error.code === 'NETWORK' ? ru.states.offline : error.message || ru.errors.llm}
                  action={
                    <Button size="sm" onClick={() => run('rewrite')}>
                      {ru.editor.retry}
                    </Button>
                  }
                >
                  Исходный текст сохранён. Можно повторить или сменить стиль.
                </Banner>
              ) : null}

              {status === 'limit' ? (
                <Banner
                  tone="warning"
                  title={ru.limit.exceeded.replace('{limit}', limit.total)}
                  action={
                    <Button size="sm" onClick={() => navigate('/login')}>
                      {ru.limit.ctaGuest}
                    </Button>
                  }
                >
                  {ru.limit.resets.replace('{time}', '9 ч')}
                </Banner>
              ) : null}

              {status === 'success' && facts ? (
                <Banner
                  tone={facts.status === 'ok' ? 'success' : 'warning'}
                  title={
                    facts.status === 'ok'
                      ? ru.facts.ok
                      : ru.facts.warning.replace('{n}', String(facts.total - facts.found))
                  }
                >
                  {facts.status === 'ok'
                    ? 'Имена, числа, даты и ссылки на месте.'
                    : 'Проверьте список в разделе «Проверка фактов». Решение всегда за вами.'}
                </Banner>
              ) : null}

              {seoReport && seoReport.total > 0 ? (
                <div style={{ marginTop: '12px' }}>
                  <Banner
                    tone={seoReport.status === 'ok' ? 'success' : 'warning'}
                    title={`SEO-ключи: ${seoReport.used} из ${seoReport.total} в тексте`}
                  >
                    <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                      {seoReport.keys.map((item) => (
                        <li key={item.key}>
                          «{item.key}» — {item.count} раз
                          {item.present ? (item.partial ? ' (в словоформах)' : '') : ' (не найден)'}
                        </li>
                      ))}
                    </ul>
                  </Banner>
                </div>
              ) : null}

              <div style={{ marginTop: status === 'idle' ? 0 : '16px' }}>
                {tab === 'result' ? (
                  hasResult ? (
                    <>
                      <label className="sr-only" htmlFor="result-text">
                        Переписанный текст
                      </label>
                      <textarea
                        id="result-text"
                        className="field result-body"
                        style={{ minHeight: '320px', lineHeight: '28px', padding: '16px' }}
                        value={edited}
                        onChange={(event) => onEdit(event.target.value)}
                      />
                      <div className="meta-row" style={{ marginTop: '12px' }}>
                        <span>{formatNumber(countChars(edited))} знаков</span>
                        <span className="dot" />
                        <span>Версия {version.number}</span>
                        <span className="dot" />
                        <span>Модель: {version.model || '—'}</span>
                        <span className="dot" />
                        <span>Автосохранение включено</span>
                      </div>
                    </>
                  ) : status === 'loading' ? null : (
                    <EmptyState
                      illustration={<EditorIllustration />}
                      title={ru.editor.emptyResult}
                      text={ru.editor.emptyResultHint}
                    />
                  )
                ) : null}

                {tab === 'diff' ? (
                  hasResult ? (
                    <DiffView before={docRef.current?.sourceText || text} after={edited} />
                  ) : (
                    <EmptyState
                      illustration={<EditorIllustration width={200} height={150} />}
                      title="Сравнение появится после генерации"
                      text="Здесь будет подсветка удалённого и добавленного."
                    />
                  )
                ) : null}

                {tab === 'facts' ? (
                  hasResult ? (
                    <FactCheckPanel
                      report={facts}
                      onAccept={() => toast('Правка принята')}
                      onRollback={rollback}
                    />
                  ) : (
                    <EmptyState
                      illustration={<EditorIllustration width={200} height={150} />}
                      title={ru.facts.empty}
                      text={ru.facts.emptyHint}
                    />
                  )
                ) : null}
              </div>
            </div>
          </section>

          <section className="card actions-card" aria-labelledby="actions-title">
            <div className="card-head">
              <h2 id="actions-title">Действия</h2>
            </div>
            <div className="action-row">
              <Button icon="copy" onClick={copy} disabled={!hasResult}>
                {ru.editor.copy}
              </Button>
              <Button icon="download" onClick={download} disabled={!hasResult}>
                {ru.editor.download}
              </Button>
              <Button icon="refresh" onClick={() => run('rewrite')} disabled={!canRun}>
                {ru.editor.again}
              </Button>
              <Button icon="undo" onClick={rollback} disabled={!hasResult || versions.length < 2}>
                {ru.editor.rollback}
              </Button>
            </div>
          </section>

          <section className="card" aria-labelledby="uniq-title">
            <div className="card-head">
              <h2 id="uniq-title">Уникальность</h2>
              <span className="badge">Text.ru</span>
            </div>
            <UniquenessWidget versionId={version?.id} initial={version?.uniqueness} />
          </section>
        </div>
      </div>

      {/* ---------- Sticky-панель на телефоне ---------- */}
      <div className="stickybar" role="group" aria-label="Основные действия">
        <Button
          variant="primary"
          loading={status === 'loading'}
          onClick={() => run('rewrite')}
          disabled={!canRun}
          title={disabledReason || undefined}
        >
          {status === 'loading' ? ru.editor.submitLoading : ru.editor.submit}
        </Button>
        <Button
          className="btn--icon"
          onClick={copy}
          disabled={!hasResult}
          aria-label={ru.editor.copy}
          title={ru.editor.copy}
        >
          <Icon name="copy" size={20} />
        </Button>
        <Button
          className="btn--icon"
          onClick={download}
          disabled={!hasResult}
          aria-label={ru.editor.download}
          title={ru.editor.download}
        >
          <Icon name="download" size={20} />
        </Button>
      </div>
    </>
  );
}
