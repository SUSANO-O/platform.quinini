/**
 * KPIs del visor de embeddings (franja inferior): agregaciones puras sobre los puntos cargados.
 */
export type KpiPoint = { type: string; agentId: string; owner?: string; ts?: string; title?: string; label: string };

const MEMORY = new Set(['knowledge', 'preference']);

export type EmbeddingKpis = {
  byType: { type: string; count: number }[];
  byAgent: { agentId: string; count: number }[];
  /** Memorias aprendidas por día (últimos `days` días, el último es hoy). */
  memoriesPerDay: { day: string; count: number }[];
  latestMemories: { title: string; type: string; owner?: string; ts?: string; agentId: string }[];
  customersWithMemory: number;
  preferences: number;
  memories: number;
};

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function computeEmbeddingKpis(points: readonly KpiPoint[], now = new Date(), days = 14): EmbeddingKpis {
  const types = new Map<string, number>();
  const agents = new Map<string, number>();
  const owners = new Set<string>();
  const perDay = new Map<string, number>();
  const mem: KpiPoint[] = [];
  let preferences = 0;
  for (const p of points) {
    types.set(p.type, (types.get(p.type) ?? 0) + 1);
    agents.set(p.agentId, (agents.get(p.agentId) ?? 0) + 1);
    if (!MEMORY.has(p.type)) continue;
    mem.push(p);
    if (p.type === 'preference') preferences++;
    if (p.owner && p.owner !== 'shared') owners.add(p.owner);
    const t = p.ts ? new Date(p.ts) : null;
    if (t && !Number.isNaN(t.getTime())) perDay.set(dayKey(t), (perDay.get(dayKey(t)) ?? 0) + 1);
  }
  const memoriesPerDay: { day: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    memoriesPerDay.push({ day: dayKey(d), count: perDay.get(dayKey(d)) ?? 0 });
  }
  const sortDesc = <T extends { count: number }>(a: T[]) => a.sort((x, y) => y.count - x.count);
  return {
    byType: sortDesc([...types].map(([type, count]) => ({ type, count }))),
    byAgent: sortDesc([...agents].map(([agentId, count]) => ({ agentId, count }))).slice(0, 6),
    memoriesPerDay,
    latestMemories: mem
      .filter((p) => p.ts)
      .sort((a, b) => (b.ts ?? '').localeCompare(a.ts ?? ''))
      .slice(0, 6)
      .map((p) => ({ title: p.title || p.label.slice(0, 60), type: p.type, owner: p.owner, ts: p.ts, agentId: p.agentId })),
    customersWithMemory: owners.size,
    preferences,
    memories: mem.length,
  };
}
