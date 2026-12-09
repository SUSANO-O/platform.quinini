import type { ReactNode } from 'react';
import { cx } from './cx';

/** Panel flotante oscuro sobre lienzos (detalle de un punto, resultados…). */
export function FloatingPanel({
  title,
  onClose,
  side = 'left',
  tone = 'warm',
  children,
}: {
  title?: ReactNode;
  onClose?: () => void;
  /** 'docked': columna fija al lado del lienzo (no lo tapa). */
  side?: 'left' | 'right' | 'docked';
  tone?: 'warm' | 'cool';
  children: ReactNode;
}) {
  return (
    <aside className={cx('ui-floating-panel', `ui-floating-panel--${side}`, `ui-floating-panel--${tone}`)}>
      {onClose ? (
        <button type="button" className="ui-floating-panel__close" onClick={onClose} aria-label="Cerrar">×</button>
      ) : null}
      {title ? <div className="ui-floating-panel__title">{title}</div> : null}
      {children}
    </aside>
  );
}

/** Sección dentro de un FloatingPanel. */
export function PanelSection({ title, accent, children }: { title?: ReactNode; accent?: string; children: ReactNode }) {
  return (
    <section className="ui-floating-panel__section">
      {title ? <div className="ui-floating-panel__section-title" style={accent ? { color: accent } : undefined}>{title}</div> : null}
      {children}
    </section>
  );
}
