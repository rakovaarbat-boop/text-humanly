import { useState } from 'react';
import { ru } from '../i18n/ru.js';
import { Banner, Button } from '../components/ui.jsx';
import { login, register, requestPasswordReset } from '../api.js';

export default function AuthPage({ mode = 'login', navigate, onSuccess }) {
  const [tab, setTab] = useState(mode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resetInfo, setResetInfo] = useState(null);

  const isLogin = tab === 'login';

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = isLogin ? await login(email, password) : await register(email, password);
      onSuccess?.(data);
    } catch (err) {
      setError(err.message || 'Не удалось выполнить вход');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setError(null);
    try {
      const data = await requestPasswordReset(email);
      setResetInfo(data.demoToken ? `Демо-токен: ${data.demoToken}` : data.message);
    } catch (err) {
      setError(err.message || 'Не удалось отправить ссылку');
    }
  };

  return (
    <div className="auth">
      <div className="card">
        <h1>{isLogin ? ru.auth.loginTitle : ru.auth.registerTitle}</h1>
        <p className="text-small" style={{ marginTop: 8 }}>
          {isLogin
            ? 'Войдите, чтобы сохранять историю версий и получить 5 генераций в день.'
            : 'Регистрация занимает минуту: email и пароль, без подтверждений.'}
        </p>

        <form className="auth__form" onSubmit={submit}>
          <div>
            <label className="field-label" htmlFor="email">
              {ru.auth.email}
            </label>
            <input
              id="email"
              className="field"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="anna@example.ru"
            />
          </div>

          <div>
            <label className="field-label" htmlFor="password">
              {ru.auth.password}
            </label>
            <input
              id="password"
              className="field"
              type="password"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Минимум 8 символов"
            />
          </div>

          {error ? (
            <div className="banner banner--error" role="alert">
              <span className="banner__icon">!</span>
              <div className="banner__body">
                <div className="banner__title">{error}</div>
              </div>
            </div>
          ) : null}

          <Button variant="primary" block type="submit" loading={busy}>
            {isLogin ? ru.auth.login : ru.auth.register}
          </Button>
        </form>

        <div className="auth__links">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setTab(isLogin ? 'register' : 'login');
              setError(null);
              setResetInfo(null);
            }}
          >
            {isLogin
              ? `${ru.auth.noAccount} ${ru.auth.register.toLowerCase()}`
              : `${ru.auth.haveAccount} ${ru.auth.login.toLowerCase()}`}
          </button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={reset}>
            {ru.auth.forgot}
          </button>
        </div>

        {resetInfo ? (
          <div style={{ marginTop: '16px' }}>
            <Banner tone="info" title="Сброс пароля">
              {resetInfo}
            </Banner>
          </div>
        ) : null}

        <div style={{ marginTop: '16px' }}>
          <Button block onClick={() => navigate('/')} icon="arrowRight">
            {ru.auth.guest}
          </Button>
        </div>

        <p className="auth__legal">
          {ru.auth.legal}{' '}
          <a href="#/privacy" onClick={() => navigate('/privacy')}>
            {ru.auth.privacy}
          </a>{' '}
          {ru.auth.and}{' '}
          <a href="#/terms" onClick={() => navigate('/terms')}>
            {ru.auth.terms}
          </a>
        </p>
      </div>
    </div>
  );
}
