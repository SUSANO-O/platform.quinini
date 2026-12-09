'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from './cx';

export type MenuItem = {
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};

/** Menú desplegable de acciones (botón "⋯"). Cierra con Esc, clic fuera o al elegir. */
export function Menu({ trigger, items, label = 'Acciones', align = 'right' }: {
  trigger: ReactNode;
  items: MenuItem[];
  label?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} className="ui-menu">
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--sm ui-menu__trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        {trigger}
      </button>
      {open && (
        <div role="menu" className={cx('ui-menu__list', `ui-menu__list--${align}`)}>
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              className={cx('ui-menu__item', it.danger && 'is-danger')}
              onClick={(e) => { e.stopPropagation(); setOpen(false); it.onSelect(); }}
            >
              {it.icon ? <span className="ui-menu__icon" aria-hidden>{it.icon}</span> : null}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
