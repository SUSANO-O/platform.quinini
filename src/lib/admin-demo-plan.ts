/** Alta de un lead como venta (plan activo) o demo (plan en prueba N días, sin pasarela). */
export const DEMO_DAYS_MIN = 1;
export const DEMO_DAYS_MAX = 90;
export const DEMO_DAY_PRESETS = [7, 14, 30] as const;

export function parseDemoDays(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '' || raw === 0) return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < DEMO_DAYS_MIN || n > DEMO_DAYS_MAX) return NaN;
  return n;
}

export function subscriptionFieldsForConvert(plan: string, demoDays: number | null, now = new Date()) {
  if (!demoDays) {
    return { plan, status: 'active' as const, trialStartedAt: null, trialEndsAt: null, adminDemo: false };
  }
  return {
    plan,
    status: 'trialing' as const,
    trialStartedAt: now,
    trialEndsAt: new Date(now.getTime() + demoDays * 86_400_000),
    adminDemo: true,
  };
}
