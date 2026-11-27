import Icon from './Icon.jsx';
import { ru } from '../i18n/ru.js';

const TYPE_LABEL = ru.facts.types;

export default function FactCheckPanel({ report, onAccept, onRollback }) {
  if (!report || report.total === 0) {
    return (
      <div className="empty" style={{ padding: '32px 16px' }}>
        <Icon name="info" size={28} />
        <h3 style={{ font: 'var(--text-h3)' }}>{ru.facts.empty}</h3>
        <p>{ru.facts.emptyHint}</p>
      </div>
    );
  }

  const ok = report.status === 'ok';
  const missing = report.entities.filter((item) => !item.present);

  return (
    <div>
      <div className={`facts-summary facts-summary--${ok ? 'ok' : 'warn'}`}>
        <div>
          <div className="facts-summary__value num">{report.coverage}%</div>
          <div className="text-small">{ru.facts.coverage}</div>
        </div>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div className="text-small">
            {report.found} {ru.facts.of} {report.total}
          </div>
          <div className="text-caption" style={{ marginTop: 4 }}>
            {ok ? ru.facts.ok : ru.facts.warning.replace('{n}', missing.length)}
          </div>
        </div>
      </div>

      {!ok ? (
        <div className="action-row" style={{ marginTop: '16px' }}>
          <button type="button" className="btn btn--sm" onClick={onAccept}>
            Принять как есть
          </button>
          <button type="button" className="btn btn--sm" onClick={onRollback}>
            <Icon name="undo" size={16} />
            Откатить версию
          </button>
        </div>
      ) : null}

      <ul className="facts-list">
        {report.entities.map((entity) => (
          <li key={entity.key}>
            <Icon
              name={entity.present ? 'check' : 'alert'}
              size={18}
              style={{ color: entity.present ? 'var(--ok)' : 'var(--warn)' }}
            />
            <span className="facts-list__value">{entity.value}</span>
            <span className="badge">{TYPE_LABEL[entity.type] || entity.type}</span>
            <span className={`facts-list__state${entity.present ? '' : ' facts-list__state--missing'}`}>
              {entity.present ? ru.facts.found : ru.facts.missing}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
