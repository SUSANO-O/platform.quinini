import type { ReactNode } from 'react';

/** Barra de progreso con color por umbral (verde < 80 % ≤ ámbar < 100 % ≤ rojo). */
export function ProgressBar({ percent, label, tone }: { percent: number; label?: ReactNode; tone?: 'auto' | 'brand' }) {
  const p = Number.isFinite(percent) ? Math.max(0, percent) : 0;
  const color = tone === 'brand' ? 'var(--accent-ui)' : p >= 100 ? '#dc2626' : p >= 80 ? '#d97706' : '#16a34a';
  return (
    <div className="ui-progress">
      <div className="ui-progress__track" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
        <div className="ui-progress__fill" style={{ width: `${Math.min(p, 100)}%`, background: color }} />
      </div>
      <span className="ui-progress__label" style={{ color }}>{label ?? `${Math.round(p)}%`}</span>
    </div>
  );
}

/** Sección plegable (detalles) con aspecto de tarjeta. */
export function Disclosure({ title, subtitle, defaultOpen, children }: {
  title: ReactNode;
  subtitle?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="ui-card ui-disclosure" open={defaultOpen}>
      <summary className="ui-disclosure__summary">
        <span>
          <span className="ui-card__title">{title}</span>
          {subtitle ? <span className="ui-card__subtitle" style={{ display: 'block' }}>{subtitle}</span> : null}
        </span>
        <span className="ui-disclosure__chevron" aria-hidden>▾</span>
      </summary>
      <div className="ui-disclosure__body">{children}</div>
    </details>
  );
}
