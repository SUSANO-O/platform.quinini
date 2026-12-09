import { describe, expect, it } from 'vitest';
import { aggregateByDocument, neighborsWithin, shortLabel, type GraphPoint } from '@/lib/embedding-graph';

const P = (id: string, src: string | undefined, x: number, type = 'chunk'): GraphPoint =>
  ({ x, y: 0, z: 0, entryId: id, agentId: 'a1', type, label: id, sourceFile: src });

describe('neighborsWithin', () => {
  it('respeta el número de saltos', () => {
    const edges: [number, number, number][] = [[0, 1, 0.9], [1, 2, 0.8], [2, 3, 0.7]];
    expect([...neighborsWithin(edges, 0, 1)].sort()).toEqual([0, 1]);
    expect([...neighborsWithin(edges, 0, 2)].sort()).toEqual([0, 1, 2]);
    expect([...neighborsWithin([], 5, 2)]).toEqual([5]);
  });
});

describe('aggregateByDocument', () => {
  it('un nodo por archivo con centro, peso y aristas entre documentos', () => {
    const pts = [P('a', 'f1.pdf', 0), P('b', 'f1.pdf', 2), P('c', 'f2.pdf', 10), P('d', undefined, 5, 'conversation')];
    const edges: [number, number, number][] = [[0, 1, 0.99], [1, 2, 0.7], [0, 2, 0.8], [2, 3, 0.5]];
    const g = aggregateByDocument(pts, edges);
    expect(g.points).toHaveLength(3);
    expect(g.points[0]!.x).toBe(1);
    expect(g.points[0]!.weight).toBe(2);
    expect(g.points[0]!.label).toContain('2 fragmentos');
    expect(g.memberOf.get('b')).toBe(0);
    expect(g.edges).toContainEqual([0, 1, 0.8]);
    expect(g.edges.some(([a, b]) => a === b)).toBe(false);
    expect(g.points[2]!.label).toContain('Conversaciones');
  });
});

describe('shortLabel', () => {
  it('usa el nombre del archivo y recorta', () => {
    expect(shortLabel(P('x', 'docs/carpeta/manual.pdf', 0))).toBe('manual.pdf');
    expect(shortLabel({ ...P('x', undefined, 0), label: 'a'.repeat(80) }).length).toBe(42);
  });
});
