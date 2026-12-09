import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  /** Estado del interruptor; sin `active` es un chip normal. */
  active?: boolean;
  /** Punto de color delante del texto (leyendas). */
  dotColor?: string;
  icon?: ReactNode;
};

/** Chip / interruptor on-off (filtros, leyendas, opciones de vista). */
export function Chip({ active = false, dotColor, icon, className, children, type = 'button', ...rest }: ChipProps) {
  return (
    <button type={type} aria-pressed={active} className={cx('ui-chip', active && 'is-active', className)} {...rest}>
      {dotColor ? <span className="ui-chip__dot" style={{ background: dotColor, color: dotColor }} aria-hidden /> : null}
      {icon ? <span className="ui-chip__icon" aria-hidden>{icon}</span> : null}
      {children}
    </button>
  );
}

/** Grupo de chips excluyentes (segmentado). */
export function ChipGroup<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: ReactNode }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="ui-chip-group">
      {options.map((o) => (
        <Chip key={o.value} active={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </Chip>
      ))}
    </div>
  );
}
