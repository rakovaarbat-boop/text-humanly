import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';

/* ---------------- Button ---------------- */

export function Button({
  variant = 'secondary',
  size,
  block,
  loading,
  icon,
  iconRight,
  children,
  className = '',
  ...rest
}) {
  const classes = [
    'btn',
    variant !== 'secondary' ? `btn--${variant}` : '',
    size === 'sm' ? 'btn--sm' : '',
    block ? 'btn--block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type="button" className={classes} {...rest}>
      {loading ? <span className="spin" aria-hidden="true" /> : icon ? <Icon name={icon} size={20} /> : null}
      {children}
      {iconRight ? <Icon name={iconRight} size={20} /> : null}
    </button>
  );
}

/* ---------------- Banner ---------------- */

const BANNER_ICON = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  error: 'alert',
};

export function Banner({ tone = 'info', title, children, action, details }) {
  return (
    <div className={`banner banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="banner__icon">
        <Icon name={BANNER_ICON[tone] || 'info'} size={20} />
      </span>
      <div className="banner__body">
        {title ? <div className="banner__title">{title}</div> : null}
        {children ? <div className="banner__text">{children}</div> : null}
        {details ? (
          <details>
            <summary>Детали</summary>
            <div className="banner__text">{details}</div>
          </details>
        ) : null}
      </div>
      {action ? <div className="banner__action">{action}</div> : null}
    </div>
  );
}

/* ---------------- Progress ---------------- */

export function ProgressBar({ value, label, right }) {
  return (
    <div>
      <div className="progress-head">
        <span className="progress-label" aria-live="polite">
          {label}
        </span>
        {right}
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}

/* ---------------- Tabs ---------------- */

export function Tabs({ items, value, onChange, label }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          className="tab"
          aria-selected={value === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {item.badge ? <span className="tab__badge">{item.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Badge ---------------- */

export function Badge({ tone, children }) {
  return <span className={`badge${tone ? ` badge--${tone}` : ''}`}>{children}</span>;
}

/* ---------------- EmptyState ---------------- */

export function EmptyState({ illustration, title, text, action }) {
  return (
    <div className="empty">
      {illustration ? <div aria-hidden="true">{illustration}</div> : null}
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  );
}

/* ---------------- Toast ---------------- */

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const timers = useRef(new Map());

  const push = useCallback((message) => {
    const id = Math.random().toString(36).slice(2);
    setItems((prev) => [...prev.slice(-2), { id, message }]);
    const timer = setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
      timers.current.delete(id);
    }, 4000);
    timers.current.set(id, timer);
  }, []);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((item) => (
          <div className="toast" key={item.id}>
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

/* ---------------- Modal ---------------- */

export function Modal({ open, title, children, onClose, actions }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.activeElement;
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(52,53,64,.48)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 80,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={ref}
        style={{ maxWidth: 560, width: '100%', maxHeight: '90vh', overflow: 'auto' }}
      >
        <div className="card-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Закрыть">
            <Icon name="x" size={20} />
          </button>
        </div>
        {children}
        {actions ? <div className="action-row" style={{ marginTop: '24px', justifyContent: 'flex-end' }}>{actions}</div> : null}
      </div>
    </div>
  );
}
