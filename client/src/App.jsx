import { useCallback, useEffect, useState } from 'react';
import TopBar from './components/TopBar.jsx';
import { ToastProvider } from './components/ui.jsx';
import EditorPage from './pages/EditorPage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import AccountPage from './pages/AccountPage.jsx';
import HistoryPage from './pages/HistoryPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import LegalPage from './pages/LegalPage.jsx';
import { getSession, logout as apiLogout, refreshSession } from './api.js';
import { ru } from './i18n/ru.js';

function parseRoute(hash) {
  const clean = (hash || '').replace(/^#/, '');
  if (!clean || clean === '/') return { name: 'editor' };
  const path = clean.split('?')[0];
  if (path === '/login') return { name: 'login' };
  if (path === '/register') return { name: 'register' };
  if (path === '/account') return { name: 'account' };
  if (path.startsWith('/history')) return { name: 'history' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/privacy') return { name: 'privacy' };
  if (path === '/terms') return { name: 'terms' };
  return { name: 'editor' };
}

export default function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const [session, setSession] = useState({ user: null, role: 'guest', limit: { used: 0, total: 3, remaining: 3 } });
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  /**
   * Восстановление сессии после F5.
   * 1. GET /api/me — сервер сам продлевает access по refresh-куке.
   * 2. Если всё же гость — пробуем POST /api/auth/refresh (access-кука
   *    могла пропасть, а refresh остаться).
   * 3. Не вышло — остаёмся гостем.
   */
  const refreshSessionState = useCallback(async () => {
    try {
      let data = await getSession();
      if (!data?.user) {
        try {
          const refreshed = await refreshSession();
          if (refreshed?.user) data = refreshed;
        } catch {
          /* refresh не сработал — значит сессии нет */
        }
      }
      setSession(data);
      return data;
    } catch {
      /* бэкенд недоступен — оставляем гостевые значения */
      return null;
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    refreshSessionState();
  }, [refreshSessionState]);

  const navigate = useCallback((path) => {
    const target = path.startsWith('#') ? path : `#${path}`;
    if (window.location.hash === target) {
      setRoute(parseRoute(target));
      return;
    }
    window.location.hash = target;
  }, []);

  const onLogout = async () => {
    try {
      const data = await apiLogout();
      setSession(data);
    } catch {
      /* ignore */
    }
    navigate('/');
  };

  const updateLimit = (next) => {
    if (!next) return;
    setSession((prev) => ({ ...prev, limit: { ...prev.limit, ...next } }));
  };

  const limit = session.limit || { used: 0, total: 3, remaining: 3 };

  return (
    <ToastProvider>
      <div className="app">
        <a className="skip-link" href="#main">
          {ru.app.skip}
        </a>

        <TopBar
          route={route.name}
          navigate={navigate}
          limit={limit}
          session={session}
          onLogout={onLogout}
        />

        {!online ? <div className="offline-bar">{ru.states.offline}</div> : null}

        <main id="main" className="page">
          {!ready ? (
            <p className="text-small">Загружаем сессию…</p>
          ) : null}

          {ready && route.name === 'editor' ? (
            <EditorPage limit={limit} onLimitChange={updateLimit} navigate={navigate} />
          ) : null}

          {ready && (route.name === 'login' || route.name === 'register') ? (
            <AuthPage
              mode={route.name}
              navigate={navigate}
              onSuccess={(data) => {
                setSession(data);
                navigate('/');
              }}
            />
          ) : null}

          {ready && route.name === 'account' ? (
            <AccountPage
              limit={limit}
              session={session}
              navigate={navigate}
              onSessionChange={setSession}
            />
          ) : null}
          {ready && route.name === 'history' ? <HistoryPage navigate={navigate} /> : null}
          {ready && route.name === 'admin' ? <AdminPage /> : null}
          {ready && route.name === 'privacy' ? <LegalPage kind="privacy" /> : null}
          {ready && route.name === 'terms' ? <LegalPage kind="terms" /> : null}
        </main>

        <footer className="footer">
          <div className="footer__inner">
            <span>© 2026 «Текст по-человечески»</span>
            <a href="#/privacy" onClick={() => navigate('/privacy')}>
              Политика конфиденциальности
            </a>
            <a href="#/terms" onClick={() => navigate('/terms')}>
              Условия использования
            </a>
            <span style={{ marginLeft: 'auto' }}>Палитра: бренд «Здоровье нации»</span>
          </div>
        </footer>
      </div>
    </ToastProvider>
  );
}
