import { describe, it, expect } from 'vitest';
import { parseDemoDays, subscriptionFieldsForConvert } from '@/lib/admin-demo-plan';
import { isAdminDemoActive, isAdminDemoExpired, resolveSubscriptionAccess } from '@/lib/subscription-access';

const NOW = new Date('2026-12-01T12:00:00Z');
const DAY = 86_400_000;

describe('alta venta/demo', () => {
  it('parseDemoDays', () => {
    expect(parseDemoDays(undefined)).toBeNull();
    expect(parseDemoDays(0)).toBeNull();
    expect(parseDemoDays(14)).toBe(14);
    expect(parseDemoDays('7')).toBe(7);
    expect(parseDemoDays(91)).toBeNaN();
    expect(parseDemoDays(2.5)).toBeNaN();
  });

  it('venta: activo sin fecha; demo: trialing hasta N días', () => {
    expect(subscriptionFieldsForConvert('plus', null, NOW)).toMatchObject({ status: 'active', trialEndsAt: null });
    const d = subscriptionFieldsForConvert('plus', 14, NOW);
    expect(d.status).toBe('trialing');
    expect(d.trialEndsAt!.getTime() - NOW.getTime()).toBe(14 * DAY);
  });

  it('demo vigente da acceso al plan; vencida cae a Free', () => {
    const base = { plan: 'plus', status: 'trialing', currentPeriodEnd: 0, adminDemo: true };
    const live = { ...base, trialEndsAt: new Date(NOW.getTime() + 3 * DAY) };
    const gone = { ...base, trialEndsAt: new Date(NOW.getTime() - DAY) };
    expect(isAdminDemoActive(live, NOW.getTime())).toBe(true);
    expect(resolveSubscriptionAccess(live, NOW.getTime())).toMatchObject({ hasAccess: true, isTrialActive: true, trialDaysRemaining: 3 });
    expect(isAdminDemoExpired(gone, NOW.getTime())).toBe(true);
    expect(resolveSubscriptionAccess(gone, NOW.getTime()).hasAccess).toBe(false);
  });

  it('trialing sin marca de demo de admin sigue sin acceso', () => {
    const t = { plan: 'plus', status: 'trialing', currentPeriodEnd: 0, trialEndsAt: new Date(NOW.getTime() + DAY) };
    expect(resolveSubscriptionAccess(t, NOW.getTime()).hasAccess).toBe(false);
  });

  it('un trial con pasarela no se trata como demo de admin', () => {
    const paddle = { plan: 'plus', status: 'trialing', currentPeriodEnd: 0, paddleSubscriptionId: 'sub_1', adminDemo: true, trialEndsAt: new Date(NOW.getTime() - DAY) };
    expect(isAdminDemoActive(paddle, NOW.getTime())).toBe(false);
    expect(isAdminDemoExpired(paddle, NOW.getTime())).toBe(false);
  });
});
