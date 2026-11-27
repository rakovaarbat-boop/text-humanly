import { useEffect, useState } from 'react';
import { ru } from '../i18n/ru.js';
import { Badge, Button, useToast } from '../components/ui.jsx';
import {
  adminErrors,
  adminLimits,
  adminOperations,
  adminRetry,
  adminSetPlan,
  adminUsers,
} from '../api.js';

const STATUS = {
  done: { label: 'Готово', tone: 'ok' },
  failed: { label: 'Ошибка', tone: 'danger' },
  running: { label: 'В работе', tone: 'accent' },
  queued: { label: 'В очереди', tone: undefined },
};

export default function AdminPage() {
  const toast = useToast();
  const [section, setSection] = useState('operations');
  const [operations, setOperations] = useState([]);
  const [errors, setErrors] = useState({ errors: [], uniquenessErrors: [] });
  const [limits, setLimits] = useState({ counters: [], guestDailyLimit: 3, userDailyLimit: 5 });
  const [users, setUsers] = useState([]);
  const [updatedAt, setUpdatedAt] = useState('');
  const [error, setError] = useState(null);

  const load = async () => {
    try {
      const [ops, errs, lims, usrs] = await Promise.all([
        adminOperations(),
        adminErrors(),
        adminLimits(),
        adminUsers().catch(() => ({ users: [] })),
      ]);
      setOperations(ops.operations);
      setErrors(errs);
      setLimits(lims);
      setUsers(usrs.users || []);
      setUpdatedAt(new Date().toLocaleTimeString('ru-RU'));
      setError(null);
    } catch (err) {
      setError(err.message || 'Не удалось загрузить консоль');
    }
  };

  const savePlan = async (userId, payload) => {
    try {
      await adminSetPlan(userId, payload);
      toast(ru.admin.planSaved);
      load();
    } catch (err) {
      toast(err.message || ru.admin.planFailed);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  const retry = async (jobId) => {
    try {
      await adminRetry(jobId);
      toast('Задача поставлена повторно');
      load();
    } catch (err) {
      toast(err.message || 'Не удалось повторить задачу');
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>{ru.admin.title}</h1>
        <p>
          {ru.admin.readOnly} · обновляется каждые 5 секунд
          {updatedAt ? ` · последнее обновление ${updatedAt}` : ''}
        </p>
      </div>

      {error ? (
        <div className="banner banner--error" role="alert">
          <span className="banner__icon">!</span>
          <div className="banner__body">
            <div className="banner__title">{error}</div>
          </div>
        </div>
      ) : null}

      <div className="admin">
        <nav className="admin__nav" aria-label="Разделы консоли">
          <button type="button" aria-current={section === 'operations'} onClick={() => setSection('operations')}>
            {ru.admin.operations}
          </button>
          <button type="button" aria-current={section === 'errors'} onClick={() => setSection('errors')}>
            {ru.admin.errors}
          </button>
          <button type="button" aria-current={section === 'limits'} onClick={() => setSection('limits')}>
            {ru.admin.limits}
          </button>
          <button type="button" aria-current={section === 'users'} onClick={() => setSection('users')}>
            {ru.admin.users}
          </button>
        </nav>

        <section className="card">
          <div className="card-head">
            <h2>
              {section === 'operations' && ru.admin.operations}
              {section === 'errors' && ru.admin.errors}
              {section === 'limits' && ru.admin.limits}
              {section === 'users' && ru.admin.users}
            </h2>
            <Button size="sm" variant="ghost" onClick={load}>
              Обновить
            </Button>
          </div>

          {section === 'users' ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>{ru.admin.plan}</th>
                    <th className="num">Лимит</th>
                    <th className="num">{ru.admin.today}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={5}>{ru.admin.noUsers}</td>
                    </tr>
                  ) : (
                    users.map((row) => (
                      <tr key={row.id}>
                        <td>{row.email}</td>
                        <td>
                          <Badge tone={row.unlimited || row.plan === 'pro' ? 'accent' : undefined}>
                            {row.unlimited ? 'Безлимит' : row.plan === 'pro' ? 'Pro' : 'Базовый'}
                          </Badge>
                        </td>
                        <td className="num">{row.unlimited ? '∞' : row.dailyLimit}</td>
                        <td className="num">{row.usedToday}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              savePlan(row.id, {
                                plan: row.plan === 'pro' ? 'free' : 'pro',
                              })
                            }
                          >
                            {row.plan === 'pro' ? ru.admin.revokePro : ru.admin.grantPro}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => savePlan(row.id, { unlimited: !row.unlimited })}
                          >
                            {row.unlimited ? ru.admin.revokeUnlimited : ru.admin.grantUnlimited}
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : section === 'limits' ? (
            <>
              <p className="text-small" style={{ marginTop: 0 }}>
                Гость — {limits.guestDailyLimit ?? 3} в день · Базовый —{' '}
                {limits.defaultUserLimit ?? limits.userDailyLimit ?? 5} в день · Pro —{' '}
                {limits.proDailyLimit ?? 100} в день. Меняются в .env
                (GUEST_DAILY_LIMIT, DEFAULT_USER_LIMIT, PRO_DAILY_LIMIT).
              </p>
              <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Сессия</th>
                    <th>Дата</th>
                    <th className="num">Использовано</th>
                  </tr>
                </thead>
                <tbody>
                  {limits.counters.length === 0 ? (
                    <tr>
                      <td colSpan={3}>Сегодня генераций ещё не было</td>
                    </tr>
                  ) : (
                    limits.counters.map((row) => (
                      <tr key={`${row.session_key}-${row.date}`}>
                        <td>{row.session_key}</td>
                        <td>{row.date}</td>
                        <td className="num">{row.generations_used}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Задача</th>
                    <th>Документ</th>
                    <th>Стиль</th>
                    <th>Провайдер</th>
                    <th>Статус</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(section === 'operations' ? operations : errors.errors).map((op) => (
                    <tr key={op.id}>
                      <td>
                        <code>{String(op.id).slice(0, 8)}</code>
                      </td>
                      <td>{op.documentTitle || `#${op.documentId || op.document_id}`}</td>
                      <td>{op.styleId || op.style_id}</td>
                      <td>{op.provider}</td>
                      <td>
                        <Badge tone={STATUS[op.status]?.tone}>{STATUS[op.status]?.label || op.status}</Badge>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          disabled={op.status !== 'failed'}
                          onClick={() => retry(op.id)}
                        >
                          {ru.admin.retry}
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {(section === 'operations' ? operations : errors.errors).length === 0 ? (
                    <tr>
                      <td colSpan={6}>Пусто</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}

          {section === 'errors' && errors.uniquenessErrors.length ? (
            <div style={{ marginTop: 24 }}>
              <h3 style={{ marginBottom: 8 }}>Ошибки Text.ru</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Версия</th>
                      <th>Код</th>
                      <th>Сообщение</th>
                      <th>Когда</th>
                    </tr>
                  </thead>
                  <tbody>
                    {errors.uniquenessErrors.map((row) => (
                      <tr key={row.id}>
                        <td>#{row.version_id}</td>
                        <td>
                          <code>{row.error_code}</code>
                        </td>
                        <td>{row.error_message}</td>
                        <td>{row.started_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
