import Icon, { LogoMark } from './Icon.jsx';
import { ru } from '../i18n/ru.js';

export default function TopBar({ route, navigate, limit, session, onLogout }) {
  const links = [
    { id: 'editor', label: ru.nav.editor, href: '#/' },
    { id: 'history', label: ru.nav.history, href: '#/history' },
    { id: 'account', label: ru.nav.account, href: '#/account' },
    { id: 'admin', label: ru.nav.admin, href: '#/admin' },
  ];

  const unlimited = Boolean(session?.unlimited) || limit.total === null;
  const over = !unlimited && limit.used >= limit.total;
  const isGuest = !session?.user;

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <a className="brand" href="#/" onClick={() => navigate('/')}>
          <LogoMark />
          <span className="brand__text">{ru.app.name}</span>
        </a>

        <nav className="topbar__nav" aria-label="Основная навигация">
          {links.map((link) => (
            <a
              key={link.id}
              className="topbar__link"
              href={link.href}
              aria-current={route === link.id ? 'page' : undefined}
              onClick={() => navigate(link.href.replace('#', ''))}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div
          className={`limit-chip${over ? ' limit-chip--over' : ''}`}
          title={unlimited ? 'Безлимит' : `Остаток генераций: ${limit.remaining ?? 0}`}
        >
          <Icon name="sparkle" size={16} />
          <span>
            <strong>{limit.used}</strong>/{unlimited ? '∞' : limit.total}
          </span>
        </div>

        {session?.plan === 'pro' || unlimited ? (
          <span className="badge badge--accent">{unlimited ? '∞' : 'Pro'}</span>
        ) : null}

        {isGuest ? (
          <a className="btn btn--sm" href="#/login" onClick={() => navigate('/login')}>
            {ru.nav.login}
          </a>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="text-small" style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {session.user.email}
            </span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onLogout}>
              Выйти
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
