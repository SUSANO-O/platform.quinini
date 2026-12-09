'use client';

import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Grid, Stars, GizmoHelper, GizmoViewport, Html } from '@react-three/drei';
import { aggregateByDocument, memoriesByOwner, neighborsWithin, ownerEdges, shortLabel } from '@/lib/embedding-graph';
import * as THREE from 'three';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Maximize2, Minimize2, RefreshCw } from '@/components/ui/icons';
import { Button, Chip, ChipGroup, Field, Input, Select, Toolbar } from '@/components/ui/atoms';
import { EmbeddingDetailPanel } from './embedding-detail-panel';
import { EmbeddingKpisStrip } from './embedding-kpis-strip';
import {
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
  /** Fragmentos que representa (vista por documento). */
  weight?: number;
  /** Cliente final dueño de la memoria (`v-…`, `id-…`, `shared`…). */
  owner?: string;
  /** Fecha y título (memorias) — para los KPIs. */
  ts?: string;
  title?: string;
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
  // Puntos finos: tamaño real en el espacio 3D, así al acercarte se separan en vez de taparse.
  return Math.min(0.012, 0.003 + 1.3 / t);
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
  dimmed,
  onHover,
  onPick,
}: {
  geometry: THREE.BufferGeometry;
  items: LaidOut[];
  baseRadius: number;
  typeKey: string;
  degree: Uint16Array;
  glow: boolean;
  /** Hay un punto activo: el resto se atenúa (como el grafo de Obsidian). */
  dimmed: boolean;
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
        opacity: 0.07,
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

  useEffect(() => {
    mat.transparent = dimmed;
    mat.opacity = dimmed ? 0.16 : 1;
    mat.depthWrite = !dimmed;
    mat.needsUpdate = true;
    glowMat.opacity = dimmed ? 0.02 : 0.07;
  }, [dimmed, mat, glowMat]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || n === 0) return;
    const g = glowRef.current;
    for (let i = 0; i < n; i++) {
      const L = items[i]!;
      // Más conexiones → punto más grande (los "hubs" del conocimiento destacan).
      const w = L.point.weight ?? 1;
      const r = baseRadius * nodeScale(degree[L.idx] ?? 0) * (w > 1 ? Math.min(3.2, 1 + Math.sqrt(w - 1) * 0.35) : 1);
      dummy.position.set(L.x, L.y, L.z);
      dummy.scale.setScalar(r);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (g) {
        dummy.scale.setScalar(r * 1.7);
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
  return 1 + Math.min(deg, 14) * 0.05;
}

/** Líneas finas entre vecinos; las del punto elegido o de la búsqueda, resaltadas. */
function EdgeLines({
  laidOut,
  edges,
  visible,
  highlight,
  color = '#8b7cf6',
  opacity = 0.3,
}: {
  laidOut: LaidOut[];
  edges: [number, number, number][];
  visible: (idx: number) => boolean;
  highlight: ReadonlySet<number>;
  color?: string;
  opacity?: number;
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
        <lineBasicMaterial color={color} transparent opacity={highlight.size ? opacity / 3 : opacity} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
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
  /** Relación "mismo cliente" entre memorias. */
  ownerLinks: [number, number, number][];
  glow: boolean;
  selectedIdx: number | null;
  hoverIdx: number | null;
  /** Vecindario aislado (solo estos índices se dibujan); null = todos. */
  focusSet: ReadonlySet<number> | null;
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
  ownerLinks,
  glow,
  selectedIdx,
  hoverIdx,
  focusSet,
  hitIdx,
  onPick,
}: Omit<SceneProps, 'autoRotate'>) {
  const activeIdx = hoverIdx ?? selectedIdx;
  const laidOut = useMemo(() => layoutAllPoints(points), [points]);
  const degree = useMemo(() => {
    const d = new Uint16Array(points.length);
    for (const [a, b] of edges) { if (a < d.length) d[a]!++; if (b < d.length) d[b]!++; }
    return d;
  }, [edges, points.length]);
  const visible = useCallback(
    (idx: number) => {
      const p = points[idx];
      return !!p && isTypeVisible(selectedTypes, typeKeyForPoint(p)) && (!focusSet || focusSet.has(idx));
    },
    [points, selectedTypes, focusSet],
  );
  const highlight = useMemo(() => {
    const h = new Set<number>(hitIdx);
    if (activeIdx != null) h.add(activeIdx);
    return h;
  }, [hitIdx, activeIdx]);
  const neighborItems = useMemo(() => {
    if (activeIdx == null) return [] as LaidOut[];
    const out: LaidOut[] = [];
    for (const [a, b] of edges) {
      if (a === activeIdx && laidOut[b] && visible(b)) out.push(laidOut[b]!);
      else if (b === activeIdx && laidOut[a] && visible(a)) out.push(laidOut[a]!);
    }
    return out;
  }, [edges, activeIdx, laidOut, visible]);
  // Nombres solo del punto activo y sus vecinos: se lee el grupo sin saturar la pantalla.
  const labelItems = useMemo(() => {
    if (activeIdx == null || !laidOut[activeIdx]) return [] as LaidOut[];
    return [laidOut[activeIdx]!, ...neighborItems].slice(0, 14);
  }, [activeIdx, laidOut, neighborItems]);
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
  const groups = useMemo(
    () => groupByType(focusSet ? laidOut.filter((L) => focusSet.has(L.idx)) : laidOut),
    [laidOut, focusSet],
  );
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
          dimmed={activeIdx != null}
          onHover={onHover}
          onPick={onPick}
        />
      ))}
      {showEdges && edges.length > 0 && <EdgeLines laidOut={laidOut} edges={edges} visible={visible} highlight={highlight} />}
      {ownerLinks.length > 0 && (
        <EdgeLines laidOut={laidOut} edges={ownerLinks} visible={visible} highlight={highlight} color="#f472b6" opacity={0.75} />
      )}
      <HighlightCloud items={neighborItems} radius={baseR * 2.2} color="#ffb347" />
      {labelItems.map((L, i) => (
        <Html key={L.idx} position={[L.x, L.y, L.z]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div
            style={{
              transform: 'translate(10px, -50%)', whiteSpace: 'nowrap', fontSize: i === 0 ? 12 : 11,
              fontWeight: i === 0 ? 700 : 500, color: i === 0 ? '#fff' : '#fde2b8',
              textShadow: '0 1px 3px #000, 0 0 8px #000',
            }}
          >
            {shortLabel(L.point)}
          </div>
        </Html>
      ))}
      <HighlightCloud items={hitItems} radius={baseR * 2.6} color="#ffd27a" />
      <HighlightCloud items={activeIdx != null && laidOut[activeIdx] ? [laidOut[activeIdx]!] : []} radius={baseR * 4} color="#ffffff" />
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
/** Vista por defecto: conocimiento + memoria, sin chats (las conversaciones son ~80 % y tapaban todo). */
const KB_VIEW = '__kb';
const KB_TYPES = 'document,chunk,knowledge,preference';
/** `type` del selector → parámetros: un tipo, varios (KB_VIEW) o todos (''). */
function typeParams(type: string): { type?: string; types?: string } {
  if (type === KB_VIEW) return { types: KB_TYPES };
  return type ? { type } : {};
}

function typeCounts(points: VizPoint[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const p of points) {
    const t = typeKeyForPoint(p);
    m[t] = (m[t] ?? 0) + 1;
  }
  return m;
}


export default function AdminEmbeddingViz3D() {
  const [rawPoints, setPoints] = useState<VizPoint[]>([]);
  const [dim, setDim] = useState<number | null>(null);
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [explained, setExplained] = useState<string | null>(null);
  const [agentId, setAgentId] = useState('');
  const [userId, setUserId] = useState('');
  const [users, setUsers] = useState<{ userId: string; email: string; name: string; agents: { name: string; hubId: string }[] }[]>([]);
  const agentNames = useMemo(() => new Map(users.flatMap((u) => u.agents.map((a) => [a.hubId, a.name] as const))), [users]);
  useEffect(() => {
    fetch('/api/admin/embedding-viz?users=1')
      .then((r) => r.json())
      .then((j: { users?: typeof users }) => setUsers(Array.isArray(j.users) ? j.users : []))
      .catch(() => {});
  }, []);
  const userAgents = users.find((u) => u.userId === userId)?.agents ?? [];
  const [type, setType] = useState<string>(KB_VIEW);
  const [pointSize, setPointSize] = useState(0.9);
  const [hover, setHover] = useState<VizPoint | null>(null);
  /** Tipos elegidos en la leyenda; vacío = todos. */
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(() => new Set());
  const [rawEdges, setEdges] = useState<[number, number, number][]>([]);
  // Vista: un punto por fragmento, o un nodo por documento (archivo/URL de origen).
  const [viewMode, setViewMode] = useState<'fragmentos' | 'documentos'>('fragmentos');
  const docGraph = useMemo(() => aggregateByDocument(rawPoints, rawEdges), [rawPoints, rawEdges]);
  const points: VizPoint[] = viewMode === 'documentos' ? docGraph.points : rawPoints;
  const edges = viewMode === 'documentos' ? docGraph.edges : rawEdges;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  /** Raíz del vecindario aislado ("ver solo su vecindario"). */
  const [localRoot, setLocalRoot] = useState<number | null>(null);
  const focusSet = useMemo(() => (localRoot == null ? null : neighborsWithin(edges, localRoot, 2)), [edges, localRoot]);
  useEffect(() => { setLocalRoot(null); setSelectedIdx(null); setHoverIdx(null); }, [viewMode]);
  const [edgesMaxN, setEdgesMaxN] = useState<number | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  // Relación por cliente: une las memorias (hechos/preferencias) de un mismo cliente final.
  const [showOwners, setShowOwners] = useState(true);
  const ownerLinks = useMemo(() => (viewMode === 'documentos' ? [] : ownerEdges(points)), [points, viewMode]);
  const ownerCounts = useMemo(() => memoriesByOwner(rawPoints), [rawPoints]);
  const [glow, setGlow] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [detail, setDetail] = useState<EntryDetail | null>(null);
  const [detailErr, setDetailErr] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<QueryHit[] | null>(null);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  // Pantalla completa: API nativa si existe; si no (Safari iOS), capa fija a toda la ventana.
  const vizRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const toggleFullscreen = useCallback(() => {
    const el = vizRef.current;
    if (!el) return;
    if (fullscreen) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      setFullscreen(false);
      return;
    }
    setFullscreen(true);
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }, [fullscreen]);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFullscreen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false); };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const indexByEntry = useMemo(() => {
    if (viewMode === 'documentos') return docGraph.memberOf;
    const m = new Map<string, number>();
    points.forEach((p, i) => m.set(p.entryId, i));
    return m;
  }, [points, viewMode, docGraph]);
  const hitIdx = useMemo(
    () => [...new Set((hits ?? []).map((h) => indexByEntry.get(h.entryId)).filter((i): i is number => typeof i === 'number'))],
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
      if (p.entryId.startsWith('doc:')) return; // nodo de documento: el panel usa sus datos agregados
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
      body: JSON.stringify({ q, agentId: agentId.trim() || undefined, userId: userId || undefined, ...typeParams(type) }),
    })
      .then(async (r) => {
        const j = (await r.json()) as { hits?: QueryHit[]; error?: string };
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setHits(Array.isArray(j.hits) ? j.hits : []);
        setAutoRotate(false);
      })
      .catch((e: unknown) => { setSearchErr(e instanceof Error ? e.message : 'Error'); setHits(null); })
      .finally(() => setSearching(false));
  }, [query, agentId, userId, type]);

  const load = useCallback(() => {
    setLoading(true);
    setErr(null);
    setMessage(null);
    setHover(null);
    setSelectedIdx(null);
    setLocalRoot(null);
    setDetail(null);
    setHits(null);
    const q = new URLSearchParams();
    // Sin `limit`: el backend devuelve todos los puntos (con un subconjunto el PCA cambiaba la forma).
    if (agentId.trim()) q.set('agentId', agentId.trim());
    else if (userId) q.set('userId', userId);
    for (const [k, v] of Object.entries(typeParams(type))) if (v) q.set(k, v);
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
  }, [agentId, userId, type]);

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
      <Toolbar>
        <Field label="Usuario" grow>
          {(id) => (
            <Select id={id} value={userId} onChange={(e) => { setUserId(e.target.value); setAgentId(''); }}>
              <option value="">Todos los usuarios</option>
              {users.map((u) => (
                <option key={u.userId} value={u.userId}>
                  {u.email}{u.name ? ` · ${u.name}` : ''} ({u.agents.length})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Agente" grow>
          {(id) => (
            <Select id={id} value={agentId} onChange={(e) => setAgentId(e.target.value)} disabled={!userId} title={userId ? '' : 'Elige primero un usuario'}>
              <option value="">{userId ? 'Todos sus agentes' : 'Todos los agentes'}</option>
              {userAgents.map((a) => (
                <option key={a.hubId} value={a.hubId}>{a.name}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Tipo">
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value)} style={{ minWidth: 130 }}>
              <option value={KB_VIEW}>Conocimiento y memoria</option>
              <option value="">Todo (incluye chats)</option>
              {TYPE_OPTIONS.filter(Boolean).map((t) => (
                <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Tamaño de puntos">
          {(id) => (
            <input id={id} type="range" min={0.35} max={1.45} step={0.03} value={pointSize} onChange={(e) => setPointSize(Number(e.target.value))} style={{ width: 130 }} />
          )}
        </Field>
        <Button onClick={load} loading={loading} icon={<RefreshCw size={15} />}>Actualizar</Button>
      </Toolbar>

      <Toolbar>
        <form onSubmit={(e) => { e.preventDefault(); runSearch(); }} style={{ display: 'flex', gap: 8, flex: '1 1 320px' }}>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Escribe una pregunta: ¿qué fragmentos recuperaría el agente?"
            aria-label="Pregunta de prueba"
          />
          <Button type="submit" variant="accent" disabled={!query.trim()} loading={searching}>
            {searching ? 'Buscando…' : 'Buscar'}
          </Button>
          {hits && <Button variant="ghost" onClick={() => { setHits(null); setQuery(''); }}>Limpiar</Button>}
        </form>
        <ChipGroup
          label="Vista"
          value={viewMode}
          onChange={setViewMode}
          options={[{ value: 'fragmentos', label: 'Por fragmento' }, { value: 'documentos', label: 'Por documento' }]}
        />
        {localRoot != null && <Chip active onClick={() => setLocalRoot(null)}>Vecindario aislado · Ver todo</Chip>}
        <Chip active={showEdges} onClick={() => setShowEdges(!showEdges)}>Conexiones</Chip>
        <Chip active={showOwners} onClick={() => setShowOwners(!showOwners)} title="Une las memorias de un mismo cliente (línea rosa)">
          Por cliente{ownerCounts.size ? ` (${[...ownerCounts.keys()].filter((o) => o !== 'shared').length})` : ''}
        </Chip>
        <Chip active={glow} onClick={() => setGlow(!glow)}>Brillo</Chip>
        <Chip active={autoRotate} onClick={() => setAutoRotate(!autoRotate)}>Girar</Chip>
      </Toolbar>
      {searchErr && <p className="ui-field__error" style={{ marginBottom: 10 }}>{searchErr}</p>}
      {err && <p className="ui-field__error" style={{ fontSize: 13, marginBottom: 12 }}>{err}</p>}
      {!err && message && points.length === 0 && <p className="ui-page-header__subtitle" style={{ marginBottom: 12 }}>{message}</p>}
      {dim != null && count > 0 && (
        <p className="ui-field__hint" style={{ fontSize: 12, marginBottom: 10 }}>
          {count.toLocaleString('es')} vectores · dimensión {dim} · PCA 3D
          {explained ? ` · conserva ${explained} de la información` : ''}
          {edges.length > 0
            ? ` · ${edges.length.toLocaleString('es')} conexiones`
            : edgesMaxN && count > edgesMaxN ? ` · conexiones solo hasta ${edgesMaxN.toLocaleString('es')} puntos` : ''}
          {viewMode === 'documentos' ? ` · ${points.length.toLocaleString('es')} documentos` : ''}
        </p>
      )}

      {points.length > 0 && (
        <div className="ui-chip-group" style={{ alignItems: 'center', marginBottom: 10 }}>
          <span className="ui-field__label" style={{ marginRight: 4 }}>Ver solo:</span>
          <Chip active={selectedTypes.size === 0} onClick={() => setSelectedTypes(new Set())}>
            Todos ({points.length.toLocaleString('es')})
          </Chip>
          {Object.entries(counts)
            .sort((x, y) => y[1] - x[1])
            .map(([t, n]) => {
              const rgb = TYPE_PALETTE[t] ?? [0.58, 0.6, 0.66];
              const css = `rgb(${Math.round(rgb[0]! * 255)},${Math.round(rgb[1]! * 255)},${Math.round(rgb[2]! * 255)})`;
              const active = selectedTypes.has(t);
              return (
                <Chip
                  key={t}
                  active={active}
                  dotColor={css}
                  title={active ? 'Quitar de la selección' : 'Ver solo este tipo (puedes sumar varios)'}
                  style={{ opacity: isTypeVisible(selectedTypes, t) ? 1 : 0.45 }}
                  onClick={() => {
                    setHover(null);
                    setSelectedTypes((prev) => toggleTypeSelection(prev, t));
                  }}
                >
                  {TYPE_LABELS[t] ?? t} ({n.toLocaleString('es')})
                </Chip>
              );
            })}
          {selectedTypes.size > 0 && (
            <span className="ui-field__hint">· mostrando {shown.toLocaleString('es')} de {points.length.toLocaleString('es')}</span>
          )}
        </div>
      )}

      <div
        ref={vizRef}
        style={{
          position: fullscreen ? 'fixed' : 'relative',
          ...(fullscreen ? { inset: 0, zIndex: 1000 } : {}),
          height: fullscreen ? '100dvh' : 'min(580px, 72vh)',
          width: '100%',
          borderRadius: fullscreen ? 0 : '12px',
          border: '1px solid var(--border)',
          overflow: 'hidden',
          background: '#06060d',
          boxShadow: 'inset 0 0 0 1px rgba(99,102,241,0.06)',
        }}
      >
        <button
          type="button"
          className="ui-canvas-btn"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          title={fullscreen ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa'}
        >
          {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          {fullscreen ? 'Salir' : 'Pantalla completa'}
        </button>
        {points.length > 0 ? (
          <>
            <div style={{ display: 'flex', width: '100%', height: '100%' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%' }}>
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
                onHover={(p) => {
                  setHover(p);
                  setHoverIdx(p ? points.indexOf(p) : null);
                }}
                edges={edges}
                showEdges={showEdges}
                ownerLinks={showOwners ? ownerLinks : []}
                glow={glow}
                selectedIdx={selectedIdx}
                hitIdx={hitIdx}
                hoverIdx={hoverIdx}
                focusSet={focusSet}
                onPick={pick}
                autoRotate={autoRotate && !hover}
              />
            </Canvas>
            </div>
            {(selectedIdx != null || hits) && (
              <EmbeddingDetailPanel
                points={points}
                selectedIdx={selectedIdx}
                detail={detail}
                detailErr={detailErr}
                neighbors={selectedNeighbors}
                hits={hits}
                indexByEntry={indexByEntry}
                isolated={localRoot != null && localRoot === selectedIdx}
                typeLabels={TYPE_LABELS}
                onPick={pick}
                onToggleIsolate={() => setLocalRoot(localRoot === selectedIdx ? null : selectedIdx)}
                onClose={() => { pick(null); setHits(null); }}
              />
            )}
            </div>
            {hover && (
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  left: 12,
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
            {loading ? 'Calculando todos los puntos…' : 'Sin puntos para mostrar.'}
          </div>
        )}
      </div>

      <EmbeddingKpisStrip
        points={rawPoints}
        typeLabels={TYPE_LABELS}
        typeColor={(t) => `#${solidTypeColor(Object.prototype.hasOwnProperty.call(TYPE_PALETTE, t) ? t : 'otro').getHexString(THREE.SRGBColorSpace)}`}
        agentName={(id) => agentNames.get(id) ?? id}
      />
    </div>
  );
}
