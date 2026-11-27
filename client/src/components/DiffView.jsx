import { useMemo, useState } from 'react';
import { diffText, diffStats } from '../lib/text.js';

export default function DiffView({ before, after }) {
  const [granularity, setGranularity] = useState('words');

  const ops = useMemo(() => diffText(before, after, granularity), [before, after, granularity]);
  const stats = useMemo(() => diffStats(ops), [ops]);

  return (
    <div>
      <div className="diff-toolbar">
        <div className="legend">
          <span className="legend__item legend__item--del">Удалено {stats.removed} зн.</span>
          <span className="legend__item legend__item--ins">Добавлено {stats.added} зн.</span>
        </div>
        <div className="segmented" role="group" aria-label="Режим сравнения">
          <button
            type="button"
            aria-pressed={granularity === 'words'}
            onClick={() => setGranularity('words')}
          >
            Слова
          </button>
          <button
            type="button"
            aria-pressed={granularity === 'lines'}
            onClick={() => setGranularity('lines')}
          >
            Строки
          </button>
        </div>
      </div>

      <div className="diff-columns">
        <div className="diff-pane">
          <div className="diff-pane__title">До</div>
          <div className="diff-body">
            {ops.map((op, index) =>
              op.type === 'ins' ? null : op.type === 'del' ? (
                <del key={index}>{op.text}</del>
              ) : (
                <span key={index}>{op.text}</span>
              )
            )}
          </div>
        </div>
        <div className="diff-pane">
          <div className="diff-pane__title">После</div>
          <div className="diff-body">
            {ops.map((op, index) =>
              op.type === 'del' ? null : op.type === 'ins' ? (
                <ins key={index}>{op.text}</ins>
              ) : (
                <span key={index}>{op.text}</span>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
