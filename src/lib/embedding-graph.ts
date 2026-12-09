/**
 * Utilidades puras del grafo de embeddings del admin (sin three.js, testeables).
 */

export type GraphPoint = {
  x: number;
  y: number;
  z: number;
  entryId: string;
  agentId: string;
  type: string;
  label: string;
  sourceFile?: string;
  /** Cuántos fragmentos representa el nodo (vista por documento). */
  weight?: number;
};

export type GraphEdge = [number, number, number];

/** Índices a ≤ `hops` saltos de `root` (incluido). */
export function neighborsWithin(edges: GraphEdge[], root: number, hops = 2): Set<number> {
  const adj = new Map<number, number[]>();
  for (const [a, b] of edges) {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  }
  const seen = new Set<number>([root]);
  let frontier = [root];
  for (let h = 0; h < hops; h++) {
    const next: number[] = [];
    for (const n of frontier) for (const m of adj.get(n) ?? []) if (!seen.has(m)) { seen.add(m); next.push(m); }
    frontier = next;
  }
  return seen;
}

/** Clave de documento: archivo/URL de origen; sin origen, las conversaciones se agrupan por agente. */
export function documentKey(p: GraphPoint): string {
  if (p.sourceFile) return `${p.agentId}::${p.sourceFile}`;
  return `${p.agentId}::(${p.type})`;
}

export function documentName(p: GraphPoint): string {
  if (p.sourceFile) return p.sourceFile;
  return p.type === 'conversation' ? `Conversaciones · ${p.agentId}` : `Sin archivo (${p.type}) · ${p.agentId}`;
}

/**
 * Un nodo por documento: posición = centro de sus fragmentos; aristas = pares de documentos con
 * fragmentos conectados (similitud = la mayor entre ellos). `memberOf` lleva cada fragmento a su nodo.
 */
export function aggregateByDocument(points: GraphPoint[], edges: GraphEdge[]) {
  const keyToIdx = new Map<string, number>();
  const sums: { x: number; y: number; z: number; n: number; first: GraphPoint }[] = [];
  const memberOf = new Map<string, number>();
  const pointDoc = new Int32Array(points.length);
  points.forEach((p, i) => {
    const k = documentKey(p);
    let d = keyToIdx.get(k);
    if (d == null) {
      d = sums.length;
      keyToIdx.set(k, d);
      sums.push({ x: 0, y: 0, z: 0, n: 0, first: p });
    }
    const s = sums[d]!;
    s.x += p.x; s.y += p.y; s.z += p.z; s.n++;
    pointDoc[i] = d;
    memberOf.set(p.entryId, d);
  });
  const docPoints: GraphPoint[] = sums.map((s) => ({
    x: s.x / s.n,
    y: s.y / s.n,
    z: s.z / s.n,
    entryId: `doc:${documentKey(s.first)}`,
    agentId: s.first.agentId,
    type: s.first.type,
    label: `${documentName(s.first)} · ${s.n} fragmento${s.n === 1 ? '' : 's'}`,
    sourceFile: s.first.sourceFile,
    weight: s.n,
  }));
  const best = new Map<number, number>();
  const D = docPoints.length;
  for (const [a, b, sim] of edges) {
    const da = pointDoc[a], db = pointDoc[b];
    if (da == null || db == null || da === db) continue;
    const lo = Math.min(da, db), hi = Math.max(da, db);
    const key = lo * D + hi;
    if ((best.get(key) ?? -Infinity) < sim) best.set(key, sim);
  }
  const docEdges: GraphEdge[] = [...best].map(([key, sim]) => [Math.floor(key / D), key % D, sim]);
  return { points: docPoints, edges: docEdges, memberOf };
}

/** Texto corto para la etiqueta flotante de un nodo. */
export function shortLabel(p: GraphPoint, max = 42): string {
  const base = p.weight ? documentName(p) : (p.sourceFile ? p.sourceFile.split('/').pop()! : p.label);
  const t = (base || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
