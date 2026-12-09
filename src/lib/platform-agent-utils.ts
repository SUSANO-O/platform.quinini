/**
 * Resolución de agentes de plataforma y conteo de uso gratuito (widget).
 */

import { connectDB } from '@/lib/db/connection';
import { ClientAgent, Widget, RequestLog, PlatformUsage, Subscription } from '@/lib/db/models';
import { PLATFORM_AGENT_FREE_REQUESTS_PER_USER_MONTH } from '@/lib/agent-plans';
import {
  resolveConversationMetering,
  type MeteringChannel,
  type MeteringDecision,
} from '@/lib/metering';

export type WidgetChatMeteringInput = {
  channel: MeteringChannel;
};

/** Resuelve un ClientAgent por id Mongo, agentHubId o slug del hub. */
export async function findClientAgentBySentId(sentAgentId: string) {
  const sent = sentAgentId.trim();
  if (!sent) return null;
  if (/^[a-f0-9]{24}$/i.test(sent)) {
    const a = await ClientAgent.findById(sent).select({ isPlatform: 1 }).lean();
    if (a) return a;
  }
  const byHub = await ClientAgent.findOne({ agentHubId: sent }).select({ isPlatform: 1 }).lean();
  if (byHub) return byHub;
  return null;
}

type CycleSub = {
  status?: string;
  currentPeriodEnd?: number;
  trialEndsAt?: Date | null;
  lsSubscriptionId?: string | null;
  paddleSubscriptionId?: string | null;
};

/** Mes calendario en hora de Colombia (YYYY-MM): el corte cae el día 1 a las 00:00 de Bogotá. */
export function bogotaMonthKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit' }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Clave del ciclo de cuota (pura, testeable).
 * - Pasarela (Lemon/Paddle): reinicia al renovar (currentPeriodEnd).
 * - Activa SIN pasarela (cliente que paga directo, p. ej. Tribu GPS): reinicia el día 1 de cada mes.
 *   Antes caía en 'lifetime' y la cuota nunca se reiniciaba.
 * - Trial: reinicia al terminar el trial (trialEndsAt).
 * - Sin suscripción: no reinicia (lifetime).
 */
export function cycleKeyForSubscription(sub: CycleSub | null, now: Date = new Date()): string {
  const hasPaidSub = Boolean(sub?.lsSubscriptionId || sub?.paddleSubscriptionId);
  const periodEnd = Number(sub?.currentPeriodEnd || 0);
  if (hasPaidSub && periodEnd > 0) return `sub_end:${periodEnd}`;
  if (!hasPaidSub && (sub?.status === 'active' || sub?.status === 'past_due')) return `month:${bogotaMonthKey(now)}`;
  if (sub?.status === 'trialing' && sub?.trialEndsAt) {
    return `trial_end:${new Date(sub.trialEndsAt).toISOString().slice(0, 10)}`;
  }
  return 'lifetime';
}

/** Clave del ciclo de cuota del usuario (ver `cycleKeyForSubscription`). */
export async function getPlatformGiftCycleKey(userId: string): Promise<string> {
  const sub = (await Subscription.findOne({ userId })
    .select({ status: 1, currentPeriodEnd: 1, trialEndsAt: 1, lsSubscriptionId: 1, paddleSubscriptionId: 1 })
    .lean()) as CycleSub | null;
  return cycleKeyForSubscription(sub);
}

/**
 * Tras un chat de widget exitoso: si el agente es de plataforma y el usuario aún no
 * superó el umbral mensual gratis, solo incrementa PlatformUsage; si no, RequestLog.
 */
export async function trackWidgetChatUsage(
  widgetToken: string,
  parsedAgentId: string,
  ok: boolean,
  tokens?: { inputTokens?: number; outputTokens?: number },
  meteringInput?: WidgetChatMeteringInput,
  preResolved?: MeteringDecision,
): Promise<MeteringDecision | null> {
  if (!ok || !widgetToken.startsWith('wt_') || !parsedAgentId.trim()) return null;

  await connectDB();

  const w = await Widget.findOne({ afhubToken: widgetToken.trim() })
    .select({ _id: 1, userId: 1 })
    .lean() as { _id: { toString(): string }; userId: string } | null;
  if (!w) return null;

  const channel = meteringInput?.channel ?? 'widget_production';
  const decision =
    preResolved ??
    (await resolveConversationMetering({
      channel,
      userId: w.userId,
      widgetId: w._id.toString(),
      agentId: parsedAgentId,
    }));

  const weight = decision.billableUnits;
  if (weight <= 0) return decision;

  const month = new Date().toISOString().slice(0, 7);
  const cycleKey = await getPlatformGiftCycleKey(w.userId);
  const agent = await findClientAgentBySentId(parsedAgentId);
  const isPlatform = agent?.isPlatform === true;

  if (isPlatform) {
    const [cycleRow, legacyMonthRow] = await Promise.all([
      PlatformUsage.findOne({ userId: w.userId, month: cycleKey }).lean(),
      PlatformUsage.findOne({ userId: w.userId, month }).lean(),
    ]) as [{ platformFreeUsed?: number } | null, { platformFreeUsed?: number } | null];

    const keyInUse = cycleRow ? cycleKey : (legacyMonthRow ? month : cycleKey);
    const row = cycleRow ?? legacyMonthRow;

    const used = row?.platformFreeUsed ?? 0;
    if (used < PLATFORM_AGENT_FREE_REQUESTS_PER_USER_MONTH) {
      await PlatformUsage.updateOne(
        { userId: w.userId, month: keyInUse },
        { $inc: { platformFreeUsed: weight } },
        { upsert: true },
      );
      return decision;
    }
  }

  const inc: Record<string, number> = { count: weight };
  if (tokens?.inputTokens) inc.inputTokens = tokens.inputTokens;
  if (tokens?.outputTokens) inc.outputTokens = tokens.outputTokens;

  await RequestLog.updateOne(
    { userId: w.userId, widgetId: w._id.toString(), month: cycleKey },
    { $inc: inc },
    { upsert: true },
  );

  const { incrementDailyConversationUsage } = await import('@/lib/conversation-daily-log');
  await incrementDailyConversationUsage(w.userId, 'agents', weight).catch(() => {});

  return decision;
}
