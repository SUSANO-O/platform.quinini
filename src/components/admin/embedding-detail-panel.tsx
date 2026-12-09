'use client';

import { Chip, FloatingPanel, PanelSection } from '@/components/ui/atoms';
import { ownerLabel } from '@/lib/embedding-graph';

type Point = { entryId: string; agentId: string; type: string; label: string; sourceFile?: string; weight?: number; owner?: string };
type Detail = {
  text: string;
  textLength: number;
  metadata?: { sourceFile?: string; timestamp?: string; chunkIndex?: number; totalChunks?: number };
};
type Hit = { entryId: string; score: number; sourceFile?: string; label: string };

/** Panel "¿De dónde sale?" + resultados de búsqueda, sobre el lienzo 3D. */
export function EmbeddingDetailPanel({
  points,
  selectedIdx,
  detail,
  detailErr,
  neighbors,
  hits,
  indexByEntry,
  isolated,
  typeLabels,
  onPick,
  onToggleIsolate,
  onClose,
}: {
  points: Point[];
  selectedIdx: number | null;
  detail: Detail | null;
  detailErr: string | null;
  neighbors: { idx: number; sim: number }[];
  hits: Hit[] | null;
  indexByEntry: Map<string, number>;
  isolated: boolean;
  typeLabels: Record<string, string>;
  onPick: (idx: number) => void;
  onToggleIsolate: () => void;
  onClose: () => void;
}) {
  const p = selectedIdx != null ? points[selectedIdx] : undefined;
  const isDoc = !!p?.weight;
  return (
    <FloatingPanel side="docked" onClose={onClose}>
      {p && (
        <PanelSection>
          <div className="ui-floating-panel__title">{isDoc ? 'Documento' : '¿De dónde sale este fragmento?'}</div>
          <Chip active={isolated} onClick={onToggleIsolate} style={{ marginBottom: 8 }}>
            {isolated ? 'Ver todo' : 'Ver solo su vecindario'}
          </Chip>
          <dl className="ui-meta">
            <dt>Tipo</dt><dd>{typeLabels[p.type] ?? p.type}</dd>
            <dt>Agente</dt><dd>{p.agentId}</dd>
            {p.owner && (
              <>
                <dt>Cliente</dt>
                <dd>
                  {ownerLabel(p.owner)}
                  {p.owner !== 'shared' ? ` · ${points.filter((x) => x.owner === p.owner).length} memorias` : ''}
                </dd>
              </>
            )}
            {(detail?.metadata?.sourceFile || p.sourceFile) && (<><dt>Origen</dt><dd>{detail?.metadata?.sourceFile || p.sourceFile}</dd></>)}
            {detail?.metadata?.chunkIndex != null && (
              <><dt>Parte</dt><dd>{detail.metadata.chunkIndex + 1}{detail.metadata.totalChunks ? ` de ${detail.metadata.totalChunks}` : ''}</dd></>
            )}
            {detail?.metadata?.timestamp && (<><dt>Fecha</dt><dd>{new Date(detail.metadata.timestamp).toLocaleString('es')}</dd></>)}
          </dl>
          <div className="ui-quote">
            {isDoc ? p.label : detailErr ? `No se pudo cargar: ${detailErr}` : detail ? detail.text || '(sin texto)' : 'Cargando…'}
            {detail && detail.textLength > detail.text.length ? '…' : ''}
          </div>
          {neighbors.length > 0 && (
            <>
              <div className="ui-floating-panel__section-title">{isDoc ? 'Documentos relacionados' : 'Fragmentos más parecidos'}</div>
              {neighbors.map(({ idx, sim }) => (
                <button key={idx} type="button" className="ui-panel-item" onClick={() => onPick(idx)}>
                  <span className="ui-panel-item__score">{Math.round(sim * 100)}%</span> {(points[idx]?.label ?? '').slice(0, 110)}
                </button>
              ))}
            </>
          )}
        </PanelSection>
      )}
      {hits && (
        <PanelSection title={`Lo que recuperaría el agente (${hits.length})`} accent="#ffd27a">
          {hits.length === 0 && <div style={{ opacity: 0.7 }}>Sin resultados.</div>}
          {hits.map((h) => {
            const idx = indexByEntry.get(h.entryId);
            return (
              <button
                key={h.entryId}
                type="button"
                className="ui-panel-item"
                disabled={idx == null}
                onClick={() => idx != null && onPick(idx)}
                title={idx == null ? 'No está entre los puntos cargados' : 'Ver detalle'}
              >
                <span className="ui-panel-item__score" style={{ color: '#ffd27a' }}>{Math.round(h.score * 100)}%</span>{' '}
                {h.sourceFile ? <span style={{ opacity: 0.7 }}>[{h.sourceFile}] </span> : null}
                {h.label.slice(0, 120)}
                {idx == null ? ' · (fuera de la vista)' : ''}
              </button>
            );
          })}
        </PanelSection>
      )}
    </FloatingPanel>
  );
}
