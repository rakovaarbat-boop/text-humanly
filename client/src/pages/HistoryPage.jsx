import { useCallback, useEffect, useState } from 'react';
import { ru } from '../i18n/ru.js';
import { Badge, Button, EmptyState, Tabs, useToast } from '../components/ui.jsx';
import { EmptyHistoryIllustration } from '../components/Illustration.jsx';
import DiffView from '../components/DiffView.jsx';
import { listDocuments, listVersions, rollbackVersion } from '../api.js';

function docIdFromHash() {
  const hash = window.location.hash || '';
  const match = /doc=(\d+)/.exec(hash);
  return match ? Number(match[1]) : null;
}

export default function HistoryPage({ navigate }) {
  const toast = useToast();
  const [documents, setDocuments] = useState([]);
  const [current, setCurrent] = useState(null);
  const [versions, setVersions] = useState([]);
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState('result');
  const [loading, setLoading] = useState(true);

  const loadVersions = useCallback(async (docId) => {
    const data = await listVersions(docId);
    setCurrent(data.document);
    setVersions(data.versions || []);
    setSelected(0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { documents: list } = await listDocuments();
        if (cancelled) return;
        setDocuments(list);

        const wanted = docIdFromHash() || list[0]?.id;
        if (wanted) await loadVersions(wanted);
      } catch {
        if (!cancelled) toast('Не удалось загрузить историю');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadVersions, toast]);

  if (loading) return <p className="text-small">Загружаем историю…</p>;

  if (!documents.length) {
    return (
      <EmptyState
        illustration={<EmptyHistoryIllustration />}
        title={ru.history.empty}
        text={ru.history.emptyHint}
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            {ru.history.cta}
          </Button>
        }
      />
    );
  }

  const version = versions[selected];
  const currentVersion = versions.find((item) => item.isCurrent) || versions[0];

  const makeCurrent = async () => {
    if (!version) return;
    try {
      await rollbackVersion(version.id);
      await loadVersions(current.id);
      toast(`Версия ${version.number} стала текущей`);
    } catch (err) {
      toast(err.message || 'Не удалось откатить версию');
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>{ru.history.title}</h1>
        <p>
          {current?.title} · {versions.length} версий · {current?.charCount} знаков
        </p>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label className="field-label" htmlFor="doc-select">
          Документ
        </label>
        <select
          id="doc-select"
          className="field"
          value={current?.id || ''}
          onChange={(event) => loadVersions(Number(event.target.value))}
        >
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {doc.title}
            </option>
          ))}
        </select>
      </div>

      <div className="history">
        <section className="card">
          <div className="card-head">
            <h2>{ru.history.versions}</h2>
          </div>
          <ul className="timeline">
            {versions.map((item, index) => (
              <li key={item.id} aria-current={index === selected}>
                <button type="button" onClick={() => setSelected(index)}>
                  Версия {item.number} · {item.styleId || 'без стиля'}
                  <span className="timeline__meta">{item.createdAt}</span>
                </button>
                {item.isCurrent ? (
                  <div style={{ marginTop: 6 }}>
                    <Badge tone="ok">{ru.history.current}</Badge>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Версия {version?.number}</h2>
            <span className="text-small">{version?.model || '—'}</span>
          </div>

          <Tabs
            label="Просмотр версии"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'result', label: 'Текст' },
              { id: 'diff', label: 'Сравнить с текущей' },
            ]}
          />

          <div style={{ marginTop: 16 }}>
            {tab === 'result' ? (
              <div className="doc-text">{version?.resultText}</div>
            ) : (
              <DiffView
                before={version?.resultText || ''}
                after={currentVersion?.resultText || ''}
              />
            )}
          </div>

          <div className="action-row" style={{ marginTop: 24 }}>
            <Button icon="undo" onClick={makeCurrent} disabled={version?.isCurrent}>
              {ru.history.makeCurrent}
            </Button>
          </div>
        </section>
      </div>
    </>
  );
}
