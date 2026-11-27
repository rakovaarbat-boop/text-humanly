import { useRef, useState } from 'react';
import Icon from './Icon.jsx';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = ['.docx', '.pdf', '.txt'];

export default function Dropzone({ onFile, onError, disabled, hint, label, linkLabel }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const handle = async (file) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    const ext = name.slice(name.lastIndexOf('.'));

    if (!ALLOWED.includes(ext)) {
      onError?.('Поддерживаются только .docx, .pdf и .txt');
      return;
    }
    if (file.size > MAX_BYTES) {
      onError?.('Файл больше 5 МБ. Выберите файл меньше или вставьте текст вручную');
      return;
    }

    setBusy(true);
    try {
      await onFile?.(file);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className={`dropzone${over ? ' dropzone--over' : ''}`}
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          if (disabled) return;
          event.preventDefault();
          setOver(false);
          handle(event.dataTransfer.files?.[0]);
        }}
      >
        {busy ? (
          <>
            <span className="spin" aria-hidden="true" />
            <span>Читаем файл…</span>
          </>
        ) : (
          <>
            <Icon name="upload" size={24} />
            <span>
              {label} <strong>{linkLabel}</strong>
            </span>
          </>
        )}
      </div>
      <div className="field-hint">
        <span>{hint}</span>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || busy}
        >
          <Icon name="file" size={16} />
          Выбрать файл
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".docx,.pdf,.txt"
        className="sr-only"
        onChange={(event) => {
          handle(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </>
  );
}
