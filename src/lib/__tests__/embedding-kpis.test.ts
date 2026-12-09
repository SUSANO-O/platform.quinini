import { describe, expect, it } from 'vitest';
import { computeEmbeddingKpis } from '@/lib/embedding-kpis';

describe('computeEmbeddingKpis', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const pts = [
    { type: 'chunk', agentId: 'a', label: 'x' },
    { type: 'chunk', agentId: 'a', label: 'x' },
    { type: 'knowledge', agentId: 'b', owner: 'v-1', ts: '2026-12-09T08:00:00Z', title: 'Vehículo', label: 'Mazda' },
    { type: 'preference', agentId: 'b', owner: 'v-1', ts: '2026-12-08T08:00:00Z', label: 'corto' },
    { type: 'knowledge', agentId: 'b', owner: 'shared', ts: '2026-11-01T08:00:00Z', label: 'viejo' },
  ];
  it('agrega por tipo, agente, día y clientes', () => {
    const k = computeEmbeddingKpis(pts, now, 7);
    expect(k.byType[0]).toEqual({ type: 'chunk', count: 2 });
    expect(k.byAgent.map((a) => a.agentId)).toEqual(['b', 'a']);
    expect(k.memoriesPerDay).toHaveLength(7);
    expect(k.memoriesPerDay.at(-1)).toEqual({ day: '2026-12-09', count: 1 });
    expect(k.memoriesPerDay.at(-2)?.count).toBe(1);
    expect(k.customersWithMemory).toBe(1);
    expect(k.preferences).toBe(1);
    expect(k.memories).toBe(3);
    expect(k.latestMemories[0]?.title).toBe('Vehículo');
  });
});
