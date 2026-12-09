import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

/** Superficie base con borde y radio del sistema. */
export function Card({ className, padded = true, ...rest }: HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return <div className={cx('ui-card', padded && 'ui-card--padded', className)} {...rest} />;
}

export function CardHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ui-card__header">
      <div>
        <h2 className="ui-card__title">{title}</h2>
        {subtitle ? <p className="ui-card__subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="ui-card__actions">{actions}</div> : null}
    </div>
  );
}

export type StatTone = 'neutral' | 'good' | 'warn' | 'bad' | 'brand';

/** Cifra destacada (KPI) con icono y nota opcional. */
export function StatCard({
  label,
  value,
  icon,
  tone = 'neutral',
  note,
}: {
  label: ReactNode;
  value: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  note?: ReactNode;
}) {
  return (
    <div className={cx('ui-card', 'ui-stat', `ui-stat--${tone}`)}>
      <div className="ui-stat__top">
        <span className="ui-stat__label">{label}</span>
        {icon ? <span className="ui-stat__icon" aria-hidden>{icon}</span> : null}
      </div>
      <div className="ui-stat__value">{value}</div>
      {note ? <div className="ui-stat__note">{note}</div> : null}
    </div>
  );
}

/** Rejilla responsive para StatCards. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="ui-stat-grid">{children}</div>;
}
