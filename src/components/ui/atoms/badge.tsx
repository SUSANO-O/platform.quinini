import type { ReactNode } from 'react';
import { cx } from './cx';
import { statusInfo, type StatusTone } from './status';

export function Badge({ tone = 'neutral', children, className }: { tone?: StatusTone; children: ReactNode; className?: string }) {
  return <span className={cx('ui-badge', `ui-badge--${tone}`, className)}>{children}</span>;
}

/** Estado traducido al español con su color (new → Nuevo, converted → Convertido…). */
export function StatusPill({ status }: { status: string | null | undefined }) {
  const { label, tone } = statusInfo(status);
  return <Badge tone={tone}>{label}</Badge>;
}
