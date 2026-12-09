'use client';

import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Grid, Stars, GizmoHelper, GizmoViewport } from '@react-three/drei';
import * as THREE from 'three';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { RefreshCw } from '@/components/ui/icons';
import {
  EMBEDDING_VIZ_DEFAULT_LIMIT,
  EMBEDDING_VIZ_LIMITS,
  formatExplainedVariance,
  isTypeVisible,
  sphereSegmentsFor,
  toggleTypeSelection,
  visibleCount,
} from '@/lib/embedding-viz-options';

export type VizPoint = {
  x: number;
  y: number;
  z: number;
  entryId: string;
  agentId: string;
  type: string;
  label: string;
  sourceFile?: string;
};

type VizPayload = {
  ok?: boolean;
  dim?: number;
  count?: number;
  points?: VizPoint[];
  message?: string;
  error?: string;
  explainedVariance?: number[];
  /** Conexiones [i, j, similitud] entre índices de `points` (k vecinos más parecidos). */
  edges?: [number, number, number][];
  edgesMaxN?: number;
};

type QueryHit = { entryId: string; agentId: string; score: number; type?: string; sourceFile?: string; label: string };
type EntryDetail = {
  entryId: string;
  agentId: string;
  text: string;
  textLength: number;
  metadata?: { type?: string; sourceFile?: string; label?: string; timestamp?: string; chunkIndex?: number; totalChunks?: number; tags?: string[] };
};

const TYPE_PALETTE: Record<string, [number, number, number]> = {
  document: [0.32, 0.92, 0.48],
  chunk: [0.38, 0.62, 1],
  conversation: [1, 0.5, 0.32],
  knowledge: [0.9, 0.42, 1],
  preference: [0.78, 0.82, 0.98],
  otro: [0.62, 0.64, 0.72],
};

const TYPE_LABELS: Record<string, string> = {
  document: 'documento',
  chunk: 'chunk',
  conversation: 'conversación',
  knowledge: 'conocimiento',
  preference: 'preferencia',
  otro: 'otro tipo',
};

type LaidOut = { point: VizPoint; idx: number; x: number; y: number; z: number };

/** Misma caja para todos los puntos; coordenadas ~[-1,1]³ */
function layoutAllPoints(points: VizPoint[]): LaidOut[] {
  const n = points.length;
  if (n === 0) return [];

  let minx = Infinity,
    miny = Infinity,
    minz = Infinity,
    maxx = -Infinity,
    maxy = -Infinity,
    maxz = -Infinity;
  for (const p of points) {
    minx = Math.min(minx, p.x);
    maxx = Math.max(maxx, p.x);
    miny = Math.min(miny, p.y);
    maxy = Math.max(maxy, p.y);
    minz = Math.min(minz, p.z);
    maxz = Math.max(maxz, p.z);
  }
  const cx = (minx + maxx) / 2;
  const cy = (miny + maxy) / 2;
  const cz = (minz + maxz) / 2;
  const span = Math.max(maxx - minx, maxy - miny, maxz - minz, 1e-9);
  const s = 2 / span;

  return points.map((p, idx) => ({
    point: p,
    idx,
    x: (p.x - cx) * s,
    y: (p.y - cy) * s,
    z: (p.z - cz) * s,
  }));
}

function typeKeyForPoint(p: VizPoint): string {
  return Object.prototype.hasOwnProperty.call(TYPE_PALETTE, p.type) ? p.type : 'otro';
}

/** Radio base según el total de puntos (misma escala para todos los tipos). */
function sphereBaseRadius(total: number): number {
  const t = Math.sqrt(Math.max(total, 1));
  return Math.min(0.028, 0.007 + 2.8 / t);
}

function solidTypeColor(typeKey: string): THREE.Color {
  const c = TYPE_PALETTE[typeKey] ?? TYPE_PALETTE.otro!;
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
}

/**
 * Un InstancedMesh por tipo: `MeshBasicMaterial.color` sólido (sin instanceColor).
 * Así el color no depende de shaders de instancia que en algunos drivers quedaban negros.
 */
function InstancedTypeCloud({
  geometry,
  items,
  baseRadius,
  typeKey,
  degree,
  glow,
  onHover,
  onPick,
}: {
  geometry: THREE.BufferGeometry;
  items: LaidOut[];
  baseRadius: number;
  typeKey: string;
  degree: Uint16Array;
  glow: boolean;
  onHover: (p: VizPoint | null) => void;
  onPick: (idx: number) => void;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const glowRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const n = items.length;

  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: solidTypeColor(typeKey),
        toneMapped: false,
        fog: false,
        depthTest: true,
        depthWrite: true,
      }),
    [typeKey],
  );

  // Halo: misma nube, más grande, aditiva y casi transparente (brillo tipo galaxia sin postproceso).
  const glowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: solidTypeColor(typeKey),
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    [typeKey],
  );

  useEffect(() => {
    return () => {
      mat.dispose();
      glowMat.dispose();
    };
  }, [mat, glowMat]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || n === 0) return;
    const g = glowRef.current;
    for (let i = 0; i < n; i++) {
      const L = items[i]!;
      // Más conexiones → punto más grande (los "hubs" del conocimiento destacan).
      const r = baseRadius * nodeScale(degree[L.idx] ?? 0);
      dummy.position.set(L.x, L.y, L.z);
      dummy.scale.setScalar(r);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (g) {
        dummy.scale.setScalar(r * 2.8);
        dummy.updateMatrix();
        g.setMatrixAt(i, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (g) g.instanceMatrix.needsUpdate = true;
  }, [items, n, baseRadius, dummy, degree, glow]);

  const handleMove = (e: ThreeEvent<PointerEvent>) => {
    const id = e.instanceId;
    if (typeof id === 'number' && id >= 0 && id < n) onHover(items[id]!.point);
    else onHover(null);
  };

  return (
    <>
      <instancedMesh
        ref={meshRef}
        args={[geometry, mat, n]}
        frustumCulled={false}
        onPointerMove={handleMove}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          const id = e.instanceId;
          if (typeof id === 'number' && id >= 0 && id < n) onPick(items[id]!.idx);
        }}
      />
      {glow && <instancedMesh ref={glowRef} args={[geometry, glowMat, n]} frustumCulled={false} raycast={() => null} />}
    </>
  );
}

function nodeScale(deg: number): number {
  return 1 + Math.min(deg, 14) * 0.07;
}

/** Líneas finas entre vecinos; las del punto elegido o de la búsqueda, resaltadas. */
function EdgeLines({
  laidOut,
  edges,
  visible,
  highlight,
}: {
  laidOut: LaidOut[];
  edges: [number, number, number][];
  visible: (idx: number) => boolean;
  highlight: ReadonlySet<number>;
}) {
  const { base, hot } = useMemo(() => {
    const b: number[] = [];
    const h: number[] = [];
    for (const [a, c] of edges) {
      const A = laidOut[a];
      const C = laidOut[c];
      if (!A || !C || !visible(a) || !visible(c)) continue;
      const target = highlight.has(a) || highlight.has(c) ? h : b;
      target.push(A.x, A.y, A.z, C.x, C.y, C.z);
    }
    const mk = (arr: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    return { base: mk(b), hot: mk(h) };
  }, [laidOut, edges, visible, highlight]);

  useEffect(() => () => { base.dispose(); hot.dispose(); }, [base, hot]);

  return (
    <>
      <lineSegments geometry={base} raycast={() => null}>
        <lineBasicMaterial color="#8b7cf6" transparent opacity={highlight.size ? 0.06 : 0.14} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </lineSegments>
      <lineSegments geometry={hot} raycast={() => null}>
        <lineBasicMaterial color="#ffb347" transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </lineSegments>
    </>
  );
}

/** Puntos destacados (elegido, sus vecinos o resultados de búsqueda) con anillo cálido. */
function HighlightCloud({ items, radius, color }: { items: LaidOut[]; radius: number; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.SphereGeometry(1, 16, 16), []);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    [color],
  );
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const d = new THREE.Object3D();
    items.forEach((L, i) => {
      d.position.set(L.x, L.y, L.z);
      d.scale.setScalar(radius);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [items, radius]);
  if (!items.length) return null;
  return <instancedMesh key={items.length} ref={ref} args={[geo, mat, items.length]} frustumCulled={false} raycast={() => null} />;
}

const TYPE_DRAW_ORDER = ['conversation', 'chunk', 'document', 'knowledge', 'preference', 'otro'] as const;

function groupByType(laidOut: LaidOut[]): { typeKey: string; items: LaidOut[] }[] {
  const m = new Map<string, LaidOut[]>();
  for (const L of laidOut) {
    const k = typeKeyForPoint(L.point);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(L);
  }
  return TYPE_DRAW_ORDER.filter((k) => (m.get(k)?.length ?? 0) > 0).map((k) => ({
    typeKey: k,
    items: m.get(k)!,
  }));
}

type SceneProps = {
  points: VizPoint[];
  pointSize: number;
  selectedTypes: ReadonlySet<string>;
  onHover: (p: VizPoint | null) => void;
  edges: [number, number, number][];
  showEdges: boolean;
  glow: boolean;
  selectedIdx: number | null;
  hitIdx: number[];
  onPick: (idx: number | null) => void;
  autoRotate: boolean;
};

function MultiTypeScatter({
  points,
  pointSize,
  selectedTypes,
  onHover,
  edges,
  showEdges,
  glow,
  selectedIdx,
  hitIdx,
  onPick,
}: Omit<SceneProps, 'autoRotate'>) {
  const laidOut = useMemo(() => layoutAllPoints(points), [points]);
  const degree = useMemo(() => {
    const d = new Uint16Array(points.length);
    for (const [a, b] of edges) { if (a < d.length) d[a]!++; if (b < d.length) d[b]!++; }
    return d;
  }, [edges, points.length]);
  const visible = useCallback(
    (idx: number) => {
      const p = points[idx];
      return !!p && isTypeVisible(selectedTypes, typeKeyForPoint(p));
    },
    [points, selectedTypes],
  );
  const highlight = useMemo(() => {
    const h = new Set<number>(hitIdx);
    if (selectedIdx != null) h.add(selectedIdx);
    return h;
  }, [hitIdx, selectedIdx]);
  const neighborItems = useMemo(() => {
    if (selectedIdx == null) return [] as LaidOut[];
    const out: LaidOut[] = [];
    for (const [a, b] of edges) {
      if (a === selectedIdx && laidOut[b]) out.push(laidOut[b]!);
      else if (b === selectedIdx && laidOut[a]) out.push(laidOut[a]!);
    }
    return out;
  }, [edges, selectedIdx, laidOut]);
  const hitItems = useMemo(() => hitIdx.map((i) => laidOut[i]).filter(Boolean) as LaidOut[], [hitIdx, laidOut]);
  // Punto de la pregunta: centro de sus resultados; se une a cada uno con una línea.
  const queryGeo = useMemo(() => {
    if (!hitItems.length) return null;
    const c = hitItems.reduce((acc, L) => [acc[0] + L.x, acc[1] + L.y, acc[2] + L.z], [0, 0, 0]).map((v) => v / hitItems.length);
    const arr: number[] = [];
    for (const L of hitItems) arr.push(c[0]!, c[1]!, c[2]!, L.x, L.y, L.z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return { g, c };
  }, [hitItems]);
  const groups = useMemo(() => groupByType(laidOut), [laidOut]);
  const segments = sphereSegmentsFor(points.length);
  const geometry = useMemo(() => new THREE.SphereGeometry(1, segments, segments), [segments]);
  const baseR = sphereBaseRadius(points.length) * pointSize;

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <>
      {/* La caja se calcula con TODOS los puntos: al filtrar, los visibles no se mueven. */}
      {groups.filter(({ typeKey }) => isTypeVisible(selectedTypes, typeKey)).map(({ typeKey, items }) => (
        <InstancedTypeCloud
          key={typeKey}
          geometry={geometry}
          items={items}
          baseRadius={baseR}
          typeKey={typeKey}
          degree={degree}
          glow={glow}
          onHover={onHover}
          onPick={onPick}
        />
      ))}
      {showEdges && edges.length > 0 && <EdgeLines laidOut={laidOut} edges={edges} visible={visible} highlight={highlight} />}
      <HighlightCloud items={neighborItems} radius={baseR * 2.2} color="#ffb347" />
      <HighlightCloud items={hitItems} radius={baseR * 2.6} color="#ffd27a" />
      <HighlightCloud items={selectedIdx != null && laidOut[selectedIdx] ? [laidOut[selectedIdx]!] : []} radius={baseR * 4} color="#ffffff" />
      {queryGeo && (
        <>
          <lineSegments geometry={queryGeo.g} raycast={() => null}>
            <lineBasicMaterial color="#ff8c1a" transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </lineSegments>
          <mesh position={queryGeo.c as [number, number, number]} raycast={() => null}>
            <sphereGeometry args={[baseR * 3.2, 20, 20]} />
            <meshBasicMaterial color="#ff8c1a" toneMapped={false} />
          </mesh>
        </>
      )}
    </>
  );
}

function EmbeddingScene(props: SceneProps) {
  const { autoRotate, ...scatter } = props;
  const axes = useMemo(() => new THREE.AxesHelper(1.12), []);
  useEffect(() => {
    return () => {
      axes.dispose();
    };
  }, [axes]);

  return (
    <>
      <color attach="background" args={['#06060d']} />
      <fog attach="fog" args={['#06060d', 2.4, 11.5]} />

      <ambientLight intensity={0.32} />
      <directionalLight position={[5.5, 7, 4.2]} intensity={0.55} color="#d4d8ff" />
      <directionalLight position={[-5, -3, -5]} intensity={0.2} color="#312e81" />
      <pointLight position={[0, 2.5, 0]} intensity={0.15} color="#6366f1" distance={8} decay={2} />

      <Stars radius={70} depth={32} count={2800} factor={2.4} saturation={0} fade speed={0.35} />

      <Grid
        position={[0, -1.14, 0]}
        args={[28, 28]}
        cellSize={0.14}
        sectionSize={1.4}
        fadeDistance={18}
        fadeStrength={1}
        infiniteGrid
        cellColor="#1a1535"
        sectionColor="#4338ca"
        cellThickness={0.85}
        sectionThickness={1.15}
      />

      <MultiTypeScatter {...scatter} />

      <primitive object={axes} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.06}
        minDistance={0.65}
        maxDistance={14}
        maxPolarAngle={Math.PI * 0.92}
        minPolarAngle={0.08}
        autoRotate={autoRotate}
        autoRotateSpeed={0.45}
      />

      <GizmoHelper alignment="bottom-right" margin={[76, 76]}>
        <GizmoViewport
          axisColors={['#f87171', '#4ade80', '#60a5fa']}
          labelColor="#e2e8f0"
          hideNegativeAxes
        />
      </GizmoHelper>
    </>
  );
}

const TYPE_OPTIONS = ['', 'document', 'chunk', 'conversation', 'knowledge', 'preference'] as const;

function typeCounts(points: VizPoint[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const p of points) {
    const t = typeKeyForPoint(p);
    m[t] = (m[t] ?? 0) + 1;
  }
  return m;
}

function legendChipStyle(active: boolean): React.CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 10px',
    borderRadius: '999px',
    border: `1px solid ${active ? '#6366f1' : 'var(--border)'}`,
    background: active ? 'rgba(99,102,241,0.16)' : 'transparent',
    color: active ? 'var(--foreground)' : 'var(--muted-foreground)',
    fontSize: '12px',
    cursor: 'pointer',
  };
}

export default function AdminEmbeddingViz3D() {
  const [points, setPoints] = useState<VizPoint[]>([]);
  const [dim, setDim] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState<number>(EMBEDDING_VIZ_DEFAULT_LIMIT);
  const [explained, setExplained] = useState<string | null>(null);
  const [agentId, setAgentId] = useState('');
  const [type, setType] = useState<string>('');
  const [pointSize, setPointSize] = useState(0.9);
  const [hover, setHover] = useState<VizPoint | null>(null);
  /** Tipos elegidos en la leyenda; vacío = todos. */
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(() => new Set());
  const [edges, setEdges] = useState<[number, number, number][]>([]);
  const [edgesMaxN, setEdgesMaxN] = useState<number | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [glow, setGlow] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [detailErr, setDetailErr] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<QueryHit[] | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  const indexByEntry = useMemo(() => {
    const m = new Map<string, number>();
    points.forEach((p, i) => m.set(p.entryId, i));
    return m;
  }, [points]);
  const hitIdx = useMemo(
    () => (hits ?? []).map((h) => indexByEntry.get(h.entryId)).filter((i): i is number => typeof i === 'number'),
    [hits, indexByEntry],
  );
  const selectedNeighbors = useMemo(() => {
    if (selectedIdx == null) return [] as { idx: number; sim: number }[];
    const out: { idx: number; sim: number }[] = [];
    for (const [a, b, sim] of edges) {
      if (a === selectedIdx) out.push({ idx: b, sim });
      else if (b === selectedIdx) out.push({ idx: a, sim });
    }
    return out.sort((x, y) => y.sim - x.sim);
  }, [edges, selectedIdx]);

  const pick = useCallback(
    (idx: number | null) => {
      setSelectedIdx(idx);
      setDetail(null);
      setDetailErr(null);
      if (idx == null) return;
      const p = points[idx];
      if (!p) return;
      setAutoRotate(false);
      fetch(`/api/admin/embedding-viz?entryId=${encodeURIComponent(p.entryId)}`)
        .then(async (r) => {
          const j = (await r.json()) as { ok?: boolean; entry?: EntryDetail; error?: string };
          if (!r.ok || !j.entry) throw new Error(j.error || `HTTP ${r.status}`);
          setDetail(j.entry);
        })
        .catch((e: unknown) => setDetailErr(e instanceof Error ? e.message : 'Error'));
    },
    [points],
  );

  const runSearch = useCallback(() => {
    const q = query.trim();
    if (!q) { setHits(null); return; }
    setSearching(true);
    setSearchErr(null);
    fetch('/api/admin/embedding-viz', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q, agentId: agentId.trim() || undefined, type: type || undefined }),
    })
      .then(async (r) => {
        const j = (await r.json()) as { hits?: QueryHit[]; error?: string };
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setHits(Array.isArray(j.hits) ? j.hits : []);
        setAutoRotate(false);
      })
      .catch((e: unknown) => { setSearchErr(e instanceof Error ? e.message : 'Error'); setHits(null); })
      .finally(() => setSearching(false));
  }, [query, agentId, type]);

  const load = useCallback(() => {
    setLoading(true);
    setErr(null);
    setMessage(null);
    setHover(null);
    setSelectedIdx(null);
    setDetail(null);
    setHits(null);
    const q = new URLSearchParams();
    q.set('limit', String(limit));
    if (agentId.trim()) q.set('agentId', agentId.trim());
    if (type) q.set('type', type);
    fetch(`/api/admin/embedding-viz?${q.toString()}`)
      .then(async (r) => {
        const j = (await r.json()) as VizPayload;
        if (!r.ok) {
          setErr(typeof j.error === 'string' ? j.error : `HTTP ${r.status}`);
          setPoints([]);
          setDim(null);
          setCount(0);
          setExplained(null);
          setEdges([]);
          return;
        }
        setPoints(Array.isArray(j.points) ? j.points : []);
        setEdges(Array.isArray(j.edges) ? j.edges : []);
        setEdgesMaxN(typeof j.edgesMaxN === 'number' ? j.edgesMaxN : null);
        setDim(typeof j.dim === 'number' ? j.dim : null);
        setCount(typeof j.count === 'number' ? j.count : (j.points?.length ?? 0));
        setMessage(typeof j.message === 'string' ? j.message : null);
        setExplained(formatExplainedVariance(j.explainedVariance));
      })
      .catch((e: unknown) => {
        setErr(e instanceof Error ? e.message : 'Error de red');
        setPoints([]);
      })
      .finally(() => setLoading(false));
  }, [limit, agentId, type]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => typeCounts(points), [points]);
  const shown = visibleCount(counts, selectedTypes);

  // Si al recargar un tipo elegido ya no existe, se quita de la selección.
  useEffect(() => {
    setSelectedTypes((prev) => {
      const kept = new Set([...prev].filter((t) => (counts[t] ?? 0) > 0));
      return kept.size === prev.size ? prev : kept;
    });
  }, [counts]);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'flex-end',
          marginBottom: '16px',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
          <span style={{ color: 'var(--muted-foreground)' }}>Límite de puntos</span>
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              background: 'var(--background)',
              color: 'var(--foreground)',
              minWidth: '120px',
            }}
          >
            {EMBEDDING_VIZ_LIMITS.map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString('es')}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', flex: '1 1 180px' }}>
          <span style={{ color: 'var(--muted-foreground)' }}>Agent ID (opcional)</span>
          <input
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            placeholder="Todos los agentes"
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              background: 'var(--background)',
              color: 'var(--foreground)',
            }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
          <span style={{ color: 'var(--muted-foreground)' }}>Tipo metadata</span>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              background: 'var(--background)',
              color: 'var(--foreground)',
              minWidth: '140px',
            }}
          >
            <option value="">Todos</option>
            {TYPE_OPTIONS.filter(Boolean).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', minWidth: '140px' }}>
          <span style={{ color: 'var(--muted-foreground)' }}>Tamaño esferas</span>
          <input
            type="range"
            min={0.35}
            max={1.45}
            step={0.03}
            value={pointSize}
            onChange={(e) => setPointSize(Number(e.target.value))}
            style={{ width: '100%' }}
          />
        </label>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: 'var(--card)',
            color: 'var(--foreground)',
            fontSize: '13px',
            cursor: loading ? 'wait' : 'pointer',
          }}
        >
          <span className={loading ? 'spin' : ''} style={{ display: 'inline-flex' }}>
            <RefreshCw size={15} />
          </span>
          Actualizar
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '12px' }}>
        <form
          onSubmit={(e) => { e.preventDefault(); runSearch(); }}
          style={{ display: 'flex', gap: '8px', flex: '1 1 320px' }}
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Escribe una pregunta: ¿qué fragmentos recuperaría el agente?"
            style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--background)', color: 'var(--foreground)' }}
          />
          <button type="submit" disabled={searching || !query.trim()} style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #f59e0b', background: 'rgba(245,158,11,0.14)', color: 'var(--foreground)', fontSize: '13px', cursor: 'pointer' }}>
            {searching ? 'Buscando…' : 'Buscar'}
          </button>
          {hits && (
            <button type="button" onClick={() => { setHits(null); setQuery(''); }} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-foreground)', fontSize: '13px', cursor: 'pointer' }}>
              Limpiar
            </button>
          )}
        </form>
        {([
          ['Conexiones', showEdges, setShowEdges],
          ['Brillo', glow, setGlow],
          ['Girar', autoRotate, setAutoRotate],
        ] as const).map(([label, on, set]) => (
          <button key={label} type="button" aria-pressed={on} onClick={() => set(!on)} style={legendChipStyle(on)}>
            {label}
          </button>
        ))}
      </div>
      {searchErr && <p style={{ color: '#f87171', fontSize: '13px', marginBottom: '10px' }}>{searchErr}</p>}

      {err && (
        <p style={{ color: '#f87171', fontSize: '14px', marginBottom: '12px' }}>{err}</p>
      )}
      {!err && message && points.length === 0 && (
        <p style={{ color: 'var(--muted-foreground)', fontSize: '14px', marginBottom: '12px' }}>{message}</p>
      )}
      {dim != null && count > 0 && (
        <p style={{ color: 'var(--muted-foreground)', fontSize: '13px', marginBottom: '10px' }}>
          {count.toLocaleString('es')} vectores · dimensión original {dim} · PCA 3D
          {explained ? ` · conserva ${explained} de la información` : ''}
          {edges.length > 0
            ? ` · ${edges.length.toLocaleString('es')} conexiones`
            : edgesMaxN && count > edgesMaxN ? ` · conexiones solo hasta ${edgesMaxN.toLocaleString('es')} puntos` : ''}
          {' '}· clic en un punto para ver de dónde sale
        </p>
      )}

      {points.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px 16px',
            marginBottom: '10px',
            fontSize: '12px',
            color: 'var(--muted-foreground)',
          }}
        >
          <span style={{ alignSelf: 'center' }}>Ver solo:</span>
          <button
            type="button"
            onClick={() => setSelectedTypes(new Set())}
            aria-pressed={selectedTypes.size === 0}
            style={legendChipStyle(selectedTypes.size === 0)}
          >
            Todos ({points.length.toLocaleString('es')})
          </button>
          {Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .map(([t, n]) => {
              const rgb = TYPE_PALETTE[t] ?? [0.58, 0.6, 0.66];
              const css = `rgb(${Math.round(rgb[0]! * 255)},${Math.round(rgb[1]! * 255)},${Math.round(rgb[2]! * 255)})`;
              const label = TYPE_LABELS[t] ?? t;
              const active = selectedTypes.has(t);
              const dimmed = !isTypeVisible(selectedTypes, t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setHover(null);
                    setSelectedTypes((prev) => toggleTypeSelection(prev, t));
                  }}
                  aria-pressed={active}
                  title={active ? 'Quitar de la selección' : 'Ver solo este tipo (puedes sumar varios)'}
                  style={{ ...legendChipStyle(active), opacity: dimmed ? 0.45 : 1 }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: css,
                      boxShadow: dimmed ? 'none' : `0 0 8px ${css}`,
                    }}
                  />
                  {label} ({n.toLocaleString('es')})
                </button>
              );
            })}
          {selectedTypes.size > 0 && (
            <span style={{ alignSelf: 'center' }}>
              · mostrando {shown.toLocaleString('es')} de {points.length.toLocaleString('es')}
            </span>
          )}
        </div>
      )}

      <div
        style={{
          position: 'relative',
          height: 'min(580px, 72vh)',
          width: '100%',
          borderRadius: '12px',
          border: '1px solid var(--border)',
          overflow: 'hidden',
          background: '#06060d',
          boxShadow: 'inset 0 0 0 1px rgba(99,102,241,0.06)',
        }}
      >
        {points.length > 0 ? (
          <>
            <Canvas
              gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
              camera={{ position: [2.45, 1.95, 2.55], fov: 48, near: 0.08, far: 80 }}
              style={{ width: '100%', height: '100%', touchAction: 'none' }}
              onCreated={({ gl }) => {
                gl.setClearColor('#06060d', 1);
              }}
              onPointerMissed={() => setSelectedIdx(null)}
            >
              <EmbeddingScene
                points={points}
                pointSize={pointSize}
                selectedTypes={selectedTypes}
                onHover={setHover}
                edges={edges}
                showEdges={showEdges}
                glow={glow}
                selectedIdx={selectedIdx}
                hitIdx={hitIdx}
                onPick={pick}
                autoRotate={autoRotate && !hover}
              />
            </Canvas>
            {(selectedIdx != null || hits) && (
              <aside
                style={{
                  position: 'absolute', top: 12, left: 12, bottom: 12, width: 'min(360px, 88%)', overflowY: 'auto',
                  padding: '14px', borderRadius: '10px', background: 'rgba(10,10,18,0.94)', border: '1px solid rgba(255,179,71,0.35)',
                  color: '#e2e8f0', fontSize: '12px', lineHeight: 1.5, boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
                }}
              >
                <button type="button" onClick={() => { pick(null); setHits(null); }} aria-label="Cerrar" style={{ float: 'right', background: 'transparent', border: 0, color: '#94a3b8', fontSize: '16px', cursor: 'pointer' }}>×</button>
                {selectedIdx != null && points[selectedIdx] && (
                  <section style={{ marginBottom: hits ? 16 : 0 }}>
                    <div style={{ fontWeight: 700, color: '#ffb347', marginBottom: 6 }}>¿De dónde sale este fragmento?</div>
                    <div style={{ fontSize: 11, opacity: 0.8, marginBottom: 8 }}>
                      <div>tipo: {TYPE_LABELS[points[selectedIdx]!.type] ?? points[selectedIdx]!.type}</div>
                      <div>agente: {points[selectedIdx]!.agentId}</div>
                      {(detail?.metadata?.sourceFile || points[selectedIdx]!.sourceFile) && (
                        <div>origen: {detail?.metadata?.sourceFile || points[selectedIdx]!.sourceFile}</div>
                      )}
                      {detail?.metadata?.chunkIndex != null && (
                        <div>parte {detail.metadata.chunkIndex + 1}{detail.metadata.totalChunks ? ` de ${detail.metadata.totalChunks}` : ''}</div>
                      )}
                      {detail?.metadata?.timestamp && <div>fecha: {new Date(detail.metadata.timestamp).toLocaleString('es')}</div>}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'rgba(255,255,255,0.04)', padding: 8, borderRadius: 6, maxHeight: 220, overflowY: 'auto' }}>
                      {detailErr ? `No se pudo cargar: ${detailErr}` : detail ? detail.text || '(sin texto)' : 'Cargando…'}
                      {detail && detail.textLength > detail.text.length ? '…' : ''}
                    </div>
                    {selectedNeighbors.length > 0 && (
                      <>
                        <div style={{ fontWeight: 600, marginTop: 10, marginBottom: 4 }}>Fragmentos más parecidos</div>
                        {selectedNeighbors.map(({ idx, sim }) => (
                          <button key={idx} type="button" onClick={() => pick(idx)} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 0, borderTop: '1px solid rgba(255,255,255,0.06)', padding: '6px 0', color: '#cbd5e1', cursor: 'pointer', fontSize: 12 }}>
                            <span style={{ color: '#ffb347' }}>{Math.round(sim * 100)}%</span> {(points[idx]?.label ?? '').slice(0, 110)}
                          </button>
                        ))}
                      </>
                    )}
                  </section>
                )}
                {hits && (
                  <section>
                    <div style={{ fontWeight: 700, color: '#ffd27a', marginBottom: 6 }}>
                      Lo que recuperaría el agente ({hits.length})
                    </div>
                    {hits.length === 0 && <div style={{ opacity: 0.7 }}>Sin resultados.</div>}
                    {hits.map((h) => {
                      const idx = indexByEntry.get(h.entryId);
                      return (
                        <button key={h.entryId} type="button" disabled={idx == null} onClick={() => idx != null && pick(idx)} title={idx == null ? 'No está entre los puntos cargados' : 'Ver detalle'} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 0, borderTop: '1px solid rgba(255,255,255,0.06)', padding: '6px 0', color: '#cbd5e1', cursor: idx == null ? 'default' : 'pointer', fontSize: 12, opacity: idx == null ? 0.6 : 1 }}>
                          <span style={{ color: '#ffd27a' }}>{Math.round(h.score * 100)}%</span>{' '}
                          {h.sourceFile ? <span style={{ opacity: 0.7 }}>[{h.sourceFile}] </span> : null}
                          {h.label.slice(0, 120)}
                          {idx == null ? ' · (fuera de la vista)' : ''}
                        </button>
                      );
                    })}
                  </section>
                )}
              </aside>
            )}
            {hover && (
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  maxWidth: 'min(340px, 92%)',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: 'rgba(15, 15, 24, 0.92)',
                  border: '1px solid rgba(99,102,241,0.35)',
                  color: '#e2e8f0',
                  fontSize: '12px',
                  lineHeight: 1.45,
                  pointerEvents: 'none',
                  boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
                }}
              >
                <div style={{ fontWeight: 700, color: '#a5b4fc', marginBottom: '6px' }}>
                  {TYPE_LABELS[hover.type] ?? hover.type}
                </div>
                <div style={{ opacity: 0.9, wordBreak: 'break-word' }}>{hover.label || '(sin texto)'}</div>
                <div style={{ marginTop: '8px', fontSize: '11px', opacity: 0.75 }}>
                  <div>agent: {hover.agentId}</div>
                  {hover.sourceFile ? <div>archivo: {hover.sourceFile}</div> : null}
                  <div style={{ marginTop: '4px', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
                    {hover.entryId}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--muted-foreground)',
              fontSize: '14px',
            }}
          >
            {loading ? `Calculando hasta ${limit.toLocaleString('es')} puntos…` : 'Sin puntos para mostrar.'}
          </div>
        )}
      </div>

      <p style={{ fontSize: '12px', color: 'var(--muted-foreground)', marginTop: '14px', lineHeight: 1.5 }}>
        Datos desde Mongo del hub (<code style={{ fontSize: '11px' }}>vector_embeddings</code>) con cabeceras{' '}
        <code style={{ fontSize: '11px' }}>BACKEND_URL</code>, <code style={{ fontSize: '11px' }}>AIBACKHUB_API_KEY</code>{' '}
        y <code style={{ fontSize: '11px' }}>AIBACKHUB_TENANT_ID</code>. Opcional: <code style={{ fontSize: '11px' }}>AIBACKHUB_ADMIN_KEY</code> si el hub exige <code style={{ fontSize: '11px' }}>x-admin-key</code>.
      </p>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        .spin { animation: spin 0.8s linear infinite; }
      `}</style>
    </div>
  );
}
