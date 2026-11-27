import { useRef } from 'react';
import Icon from './Icon.jsx';

export default function StylePicker({ styles, value, onChange, disabled }) {
  const refs = useRef([]);

  const onKeyDown = (event, index) => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
        : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + styles.length) % styles.length;
    onChange(styles[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div className="style-grid" role="radiogroup" aria-label="Стиль текста">
      {styles.map((style, index) => {
        const checked = value === style.id;
        return (
          <button
            key={style.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked || (!value && index === 0) ? 0 : -1}
            className="style-card"
            disabled={disabled}
            onClick={() => onChange(style.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className="style-card__name">{style.name}</span>
            <span className="style-card__desc">{style.description}</span>
            <span className="style-card__check" aria-hidden="true">
              <Icon name="check" size={16} strokeWidth={2.5} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
