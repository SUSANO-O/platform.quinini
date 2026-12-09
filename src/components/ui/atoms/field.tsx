import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cx } from './cx';

/** Etiqueta + control + ayuda/error. Pasa el id al control vía render-prop. */
export function Field({
  label,
  hint,
  error,
  className,
  grow,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  /** Ocupa el espacio sobrante en una fila flex. */
  grow?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cx('ui-field', grow && 'ui-field--grow', className)}>
      <label htmlFor={id} className="ui-field__label">{label}</label>
      {children(id)}
      {error ? <p className="ui-field__error" role="alert">{error}</p> : hint ? <p className="ui-field__hint">{hint}</p> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx('ui-input', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={cx('ui-input', 'ui-select', className)} {...rest}>
      {children}
    </select>
  );
});
