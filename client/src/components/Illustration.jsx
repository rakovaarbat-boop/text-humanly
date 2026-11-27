/**
 * Плоские 2D-иллюстрации в палитре бренда (без внешних ассетов).
 * Стиль: штрих 2 px, заливка surface/paper, акцент — accent.
 */

export function EditorIllustration({ width = 260, height = 190 }) {
  return (
    <svg width={width} height={height} viewBox="0 0 260 190" fill="none" aria-hidden="true">
      <rect x="34" y="24" width="140" height="150" rx="14" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <rect x="54" y="48" width="100" height="8" rx="4" fill="var(--accent-line)" />
      <rect x="54" y="68" width="78" height="8" rx="4" fill="var(--line)" />
      <rect x="54" y="88" width="92" height="8" rx="4" fill="var(--line)" />
      <rect x="54" y="108" width="64" height="8" rx="4" fill="var(--line)" />
      <rect x="54" y="128" width="84" height="8" rx="4" fill="var(--line)" />
      <rect x="150" y="86" width="72" height="72" rx="16" fill="var(--accent-tint)" stroke="var(--accent-line)" strokeWidth="2" />
      <path d="M170 128h32M186 112v32" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="206" cy="70" r="7" fill="var(--brand-pink)" opacity="0.55" />
      <circle cx="44" cy="160" r="5" fill="var(--accent-soft)" opacity="0.5" />
    </svg>
  );
}

export function EmptyHistoryIllustration({ width = 240, height = 180 }) {
  return (
    <svg width={width} height={height} viewBox="0 0 240 180" fill="none" aria-hidden="true">
      <rect x="40" y="52" width="120" height="96" rx="12" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <path d="M40 76h120" stroke="var(--line)" strokeWidth="2" />
      <rect x="58" y="96" width="62" height="8" rx="4" fill="var(--line)" />
      <rect x="58" y="114" width="44" height="8" rx="4" fill="var(--line)" />
      <circle cx="170" cy="112" r="26" fill="var(--accent-tint)" stroke="var(--accent-line)" strokeWidth="2" />
      <path d="M170 100v12l8 5" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="196" cy="52" r="6" fill="var(--brand-pink)" opacity="0.5" />
    </svg>
  );
}

export function ErrorIllustration({ width = 200, height = 150 }) {
  return (
    <svg width={width} height={height} viewBox="0 0 200 150" fill="none" aria-hidden="true">
      <rect x="46" y="26" width="108" height="76" rx="12" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <path d="M46 46h108" stroke="var(--line)" strokeWidth="2" />
      <circle cx="60" cy="36" r="3" fill="var(--line)" />
      <circle cx="70" cy="36" r="3" fill="var(--line)" />
      <path d="M74 66h52M74 80h34" stroke="var(--line)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="150" cy="106" r="22" fill="var(--danger-bg)" stroke="var(--danger-line)" strokeWidth="2" />
      <path d="M150 96v8M150 112v2" stroke="var(--danger)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function LimitIllustration({ width = 200, height = 150 }) {
  return (
    <svg width={width} height={height} viewBox="0 0 200 150" fill="none" aria-hidden="true">
      <circle cx="100" cy="78" r="44" fill="var(--surface)" stroke="var(--line)" strokeWidth="2" />
      <path d="M100 52v26l18 10" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <path d="M100 34v-8M100 130v8M56 78h-8M152 78h8" stroke="var(--line)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="150" cy="40" r="6" fill="var(--brand-pink)" opacity="0.5" />
    </svg>
  );
}
