import { describe, expect, it } from 'vitest';
import { memoriesByOwner, ownerEdges, ownerLabel } from '@/lib/embedding-graph';

describe('relación por cliente', () => {
  const pts = [
    { type: 'knowledge', owner: 'v-aaa111' },
    { type: 'chunk' },
    { type: 'preference', owner: 'v-aaa111' },
    { type: 'knowledge', owner: 'shared' },
    { type: 'knowledge', owner: 'id-bbb222' },
    { type: 'knowledge', owner: 'v-aaa111' },
  ];
  it('une solo memorias del mismo cliente, nunca las compartidas', () => {
    expect(ownerEdges(pts)).toEqual([[0, 2, 1], [0, 5, 1]]);
  });
  it('cuenta memorias por cliente y etiqueta legible', () => {
    expect(memoriesByOwner(pts).get('v-aaa111')).toBe(3);
    expect(ownerLabel('shared')).toBe('Compartida del agente');
    expect(ownerLabel('id-xyz123456')).toBe('Cliente verificado ·123456');
  });
});
