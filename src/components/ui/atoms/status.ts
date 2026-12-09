/** Estados en inglés (Mongo/pasarelas) → etiqueta en español + tono visual. Puro, testeable. */
export type StatusTone = 'neutral' | 'info' | 'good' | 'warn' | 'bad';

const MAP: Record<string, { label: string; tone: StatusTone }> = {
  new: { label: 'Nuevo', tone: 'info' },
  contacted: { label: 'Contactado', tone: 'warn' },
  qualified: { label: 'Calificado', tone: 'info' },
  discarded: { label: 'Descartado', tone: 'neutral' },
  converted: { label: 'Convertido', tone: 'good' },
  lost: { label: 'Perdido', tone: 'bad' },
  active: { label: 'Activo', tone: 'good' },
  trialing: { label: 'En prueba', tone: 'info' },
  past_due: { label: 'Pago pendiente', tone: 'warn' },
  incomplete: { label: 'Incompleto', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'bad' },
  cancelled: { label: 'Cancelado', tone: 'bad' },
  paused: { label: 'Pausado', tone: 'warn' },
  disabled: { label: 'Desactivado', tone: 'neutral' },
  pending: { label: 'Pendiente', tone: 'warn' },
  paid: { label: 'Pagado', tone: 'good' },
  failed: { label: 'Falló', tone: 'bad' },
  ok: { label: 'Operativo', tone: 'good' },
  error: { label: 'Error', tone: 'bad' },
};

export function statusInfo(status: string | null | undefined): { label: string; tone: StatusTone } {
  const key = String(status ?? '').trim().toLowerCase();
  if (!key) return { label: '—', tone: 'neutral' };
  return MAP[key] ?? { label: key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' '), tone: 'neutral' };
}
