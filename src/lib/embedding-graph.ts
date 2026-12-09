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

/** Punto con dueño de memoria (cliente final), si lo tiene. */
type OwnedPoint = { type: string; owner?: string };

const MEMORY_TYPES = new Set(['knowledge', 'preference']);

/** Texto legible del dueño de una memoria. */
export function ownerLabel(owner: string | undefined): string {
  if (!owner) return '';
  if (owner === 'shared') return 'Compartida del agente';
  const tail = owner.slice(-6);
  if (owner.startsWith('id-')) return `Cliente verificado ·${tail}`;
  if (owner.startsWith('u-')) return `Usuario BotIvA ·${tail}`;
  if (owner.startsWith('v-')) return `Visitante ·${tail}`;
  if (owner.startsWith('s-')) return `Sesión ·${tail}`;
  return owner;
}

/**
 * Relación "mismo cliente": une las memorias (hechos y preferencias) de cada cliente final en
 * estrella desde la primera. Las compartidas del agente no se unen (no son de nadie).
 */
export function ownerEdges(points: readonly OwnedPoint[]): [number, number, number][] {
  const firstByOwner = new Map<string, number>();
  const out: [number, number, number][] = [];
  points.forEach((p, i) => {
    if (!p.owner || p.owner === 'shared' || !MEMORY_TYPES.has(p.type)) return;
    const first = firstByOwner.get(p.owner);
    if (first == null) firstByOwner.set(p.owner, i);
    else out.push([first, i, 1]);
  });
  return out;
}

/** Cuántas memorias tiene cada cliente. */
export function memoriesByOwner(points: readonly OwnedPoint[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of points) {
    if (!p.owner || !MEMORY_TYPES.has(p.type)) continue;
    m.set(p.owner, (m.get(p.owner) ?? 0) + 1);
  }
  return m;
}
