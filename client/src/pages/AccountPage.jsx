import { useEffect, useState } from 'react';
import { ru } from '../i18n/ru.js';
import { Badge, Button, Modal, useToast } from '../components/ui.jsx';
import { formatNumber, plural } from '../lib/text.js';
import {
  activatePro,
  cancelPlan,
  deleteAllDocuments,
  deleteDocument,
  getPlans,
  listDocuments,
} from '../api.js';

export default function AccountPage({ limit, session, navigate, onSessionChange }) {
  const toast = useToast();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [confirmWord, setConfirmWord] = useState('');
  const [plans, setPlans] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoading(true);
    listDocuments()
      .then(({ documents: list }) => setDocuments(list))
      .catch(() => toast('Не удалось загрузить документы'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    getPlans()
      .then(setPlans)
      .catch(() => setPlans(null));
  }, []);

  const close = () => {
    setModal(null);
    setConfirmWord('');
  };

  const removeAll = async () => {
    try {
      const result = await deleteAllDocuments();
      toast(`Удалено документов: ${result.deleted}`);
      setDocuments([]);
    } catch (err) {
      toast(err.message || 'Не удалось удалить историю');
    }
    close();
  };

  const removeOne = async (id) => {
    try {
      await deleteDocument(id);
      setDocuments((prev) => prev.filter((item) => item.id !== id));
      toast('Документ удалён');
    } catch (err) {
      toast(err.message || 'Не удалось удалить документ');
    }
  };

  const changePlan = async (action) => {
    setBusy(true);
    try {
      const data = action === 'pro' ? await activatePro() : await cancelPlan();
      onSessionChange?.(data);
      toast(ru.account.planChanged);
      getPlans().then(setPlans).catch(() => {});
    } catch (err) {
      toast(err.message || ru.account.planFailed);
    } finally {
      setBusy(false);
    }
  };

  const isGuest = !session?.user;
  const unlimited = Boolean(session?.unlimited);
  const plan = session?.plan || (isGuest ? 'guest' : 'free');
  const planName = unlimited ? ru.account.planUnlimited : ru.account[`plan${plan[0].toUpperCase()}${plan.slice(1)}`] || plan;
  const dailyLimit = session?.dailyLimit ?? (isGuest ? limit.total : null);
  const proLimit = plans?.plans?.find((item) => item.id === 'pro')?.dailyLimit ?? 100;
  const proPrice = plans?.plans?.find((item) => item.id === 'pro')?.price ?? 0;
  const expiresLabel = session?.planExpiresAt
    ? new Date(session.planExpiresAt).toLocaleDateString('ru-RU')
    : null;
  const limitLabel = (value) =>
    ru.account.perDay.replace('{n}', `${value} ${plural(value, ru.account.generation)}`);

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="page-head">
        <h1>{ru.account.title}</h1>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>{ru.account.profile}</h2>
          <Badge tone="accent">{session?.user ? 'Пользователь' : 'Гость'}</Badge>
        </div>
        <dl className="meta-row" style={{ gap: '24px', flexWrap: 'wrap' }}>
          <div>
            <dt className="text-caption">{ru.account.email}</dt>
            <dd style={{ margin: 0 }}>{session?.user?.email || 'Гостевой режим'}</dd>
          </div>
          <div>
            <dt className="text-caption">{ru.account.role}</dt>
            <dd style={{ margin: 0 }}>{session?.user?.role || 'guest'}</dd>
          </div>
          <div>
            <dt className="text-caption">{ru.account.since}</dt>
            <dd style={{ margin: 0 }}>{session?.user?.createdAt || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{ru.account.plan}</h2>
          <Badge tone={unlimited || plan === 'pro' ? 'accent' : undefined}>{planName}</Badge>
        </div>

        <p style={{ marginTop: 0 }}>
          <strong>{ru.account.planCurrent}:</strong> {planName}
          {unlimited
            ? ` — ${ru.account.unlimited}`
            : dailyLimit
              ? ` — ${limitLabel(dailyLimit)}`
              : ''}
        </p>

        {isGuest ? (
          <>
            <p className="text-small">{ru.account.planGuestHint}</p>
            <Button size="sm" onClick={() => navigate('/login')}>
              {ru.account.loginToBuy}
            </Button>
          </>
        ) : null}

        {!isGuest && unlimited ? (
          <p className="text-small">
            Безлимитный доступ выдан администратором. Ограничения по количеству генераций не действуют.
          </p>
        ) : null}

        {!isGuest && !unlimited && plan === 'free' ? (
          <>
            <p className="text-small">{ru.account.planFreeHint}</p>
            <p className="text-small">{ru.account.planProHint.replace('{n}', proLimit)}</p>
            {plans?.demoBilling === false ? (
              <p className="text-small" style={{ marginBottom: 0 }}>
                {ru.account.proByAdmin}
              </p>
            ) : (
              <>
                <div className="action-row">
                  <Button size="sm" onClick={() => changePlan('pro')} disabled={busy}>
                    {busy
                      ? ru.account.activating
                      : `${ru.account.activatePro}${proPrice ? ` · ${proPrice} ₽` : ''}`}
                  </Button>
                </div>
                <p className="text-small" style={{ marginBottom: 0 }}>
                  {ru.account.demoNote}
                </p>
              </>
            )}
          </>
        ) : null}

        {!isGuest && !unlimited && plan === 'pro' ? (
          <>
            <p className="text-small">
              {expiresLabel ? ru.account.proActive.replace('{date}', expiresLabel) : ru.account.planProHint.replace('{n}', proLimit)}
            </p>
            <div className="action-row">
              <Button size="sm" variant="ghost" onClick={() => changePlan('free')} disabled={busy}>
                {ru.account.cancelPro}
              </Button>
            </div>
          </>
        ) : null}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{ru.account.limits}</h2>
          <span className="text-small">{ru.account.reset}</span>
        </div>
        {unlimited ? (
          <p className="text-small" style={{ marginTop: 0 }}>
            {ru.account.unlimited} · сегодня: {limit.used}
          </p>
        ) : (
          <>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.min(100, ((limit.used || 0) / (limit.total || 1)) * 100)}%`,
                }}
              />
            </div>
            <p className="text-small" style={{ marginTop: 8 }}>
              {ru.account.used}: {limit.used} из {limit.total} генераций
            </p>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{ru.account.documents}</h2>
          <Button size="sm" onClick={() => navigate('/')}>
            Новый текст
          </Button>
        </div>

        {loading ? (
          <p className="text-small">Загружаем…</p>
        ) : documents.length === 0 ? (
          <p className="text-small">Пока нет документов.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Название</th>
                  <th className="num">Знаков</th>
                  <th>Создан</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <a href="#/history" onClick={() => navigate(`/history?doc=${doc.id}`)}>
                        {doc.title}
                      </a>
                    </td>
                    <td className="num">{formatNumber(doc.charCount)}</td>
                    <td>{doc.createdAt}</td>
                    <td style={{ textAlign: 'right' }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => removeOne(doc.id)}
                        aria-label={`Удалить «${doc.title}»`}
                      >
                        Удалить
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{ru.account.danger}</h2>
        </div>
        <div className="action-row">
          <Button variant="danger-ghost" onClick={() => setModal('history')} disabled={!documents.length}>
            {ru.account.deleteHistory}
          </Button>
          <Button variant="danger-ghost" onClick={() => setModal('account')}>
            {ru.account.deleteAccount}
          </Button>
        </div>
      </section>

      <Modal
        open={modal !== null}
        title={modal === 'account' ? ru.account.deleteAccount : ru.account.deleteHistory}
        onClose={close}
        actions={
          <>
            <Button onClick={close}>{ru.account.cancel}</Button>
            <Button
              variant="danger-ghost"
              disabled={
                modal === 'account'
                  ? confirmWord.trim().toLowerCase() !== ru.account.confirmWord
                  : false
              }
              onClick={removeAll}
            >
              {ru.account.confirmBtn}
            </Button>
          </>
        }
      >
        <p className="text-small">
          {modal === 'account'
            ? 'Аккаунт и все документы будут удалены без возможности восстановления.'
            : 'Все документы и версии будут удалены. Исходные файлы на сервере не хранятся.'}
        </p>
        {modal === 'account' ? (
          <div style={{ marginTop: 16 }}>
            <label className="field-label" htmlFor="confirm-word">
              {ru.account.confirm}
            </label>
            <input
              id="confirm-word"
              className="field"
              value={confirmWord}
              onChange={(event) => setConfirmWord(event.target.value)}
              placeholder={ru.account.confirmWord}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
