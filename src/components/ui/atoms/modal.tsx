'use client';

import { useEffect, type ReactNode } from 'react';
import { cx } from './cx';

/** Diálogo modal: fondo, Esc para cerrar, título, cuerpo y pie de acciones. */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  footer,
  size = 'md',
  children,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  children?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ui-modal__backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" className={cx('ui-modal', `ui-modal--${size}`)} onClick={(e) => e.stopPropagation()}>
        <div className="ui-modal__head">
          <h2 className="ui-modal__title">{title}</h2>
          {subtitle ? <p className="ui-modal__subtitle">{subtitle}</p> : null}
        </div>
        {children ? <div className="ui-modal__body">{children}</div> : null}
        {footer ? <div className="ui-modal__footer">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Aviso dentro de un formulario o modal. */
export function Callout({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'good'; children: ReactNode }) {
  return <div className={cx('ui-callout', `ui-callout--${tone}`)}>{children}</div>;
}
