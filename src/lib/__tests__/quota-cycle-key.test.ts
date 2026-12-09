import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db/models', () => ({ Subscription: {}, Widget: {}, ClientAgent: {}, RequestLog: {}, PlatformUsage: {} }));
import { bogotaMonthKey, cycleKeyForSubscription } from '@/lib/platform-agent-utils';

describe('cycleKeyForSubscription', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  it('activa sin pasarela (pago directo) → mes calendario', () => {
    expect(cycleKeyForSubscription({ status: 'active', currentPeriodEnd: 1799725620 }, now)).toBe('month:2026-12');
  });
  it('con pasarela → renovación', () => {
    expect(cycleKeyForSubscription({ status: 'active', currentPeriodEnd: 123, lsSubscriptionId: 'ls_1' }, now)).toBe('sub_end:123');
  });
  it('trial y sin suscripción', () => {
    expect(cycleKeyForSubscription({ status: 'trialing', trialEndsAt: new Date('2026-12-20T00:00:00Z') }, now)).toBe('trial_end:2026-12-20');
    expect(cycleKeyForSubscription(null, now)).toBe('lifetime');
    expect(cycleKeyForSubscription({ status: 'canceled' }, now)).toBe('lifetime');
  });
});

describe('bogotaMonthKey', () => {
  it('el corte es el 1 a las 00:00 de Bogotá (05:00 UTC)', () => {
    expect(bogotaMonthKey(new Date('2027-01-01T04:59:00Z'))).toBe('2026-12');
    expect(bogotaMonthKey(new Date('2027-01-01T05:00:00Z'))).toBe('2027-01');
  });
});
