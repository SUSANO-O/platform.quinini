'use client';

/**
 * Franja de KPIs bajo el gráfico 3D (estilo panel de control oscuro): vectores por tipo,
 * memorias aprendidas por día, últimas memorias, agentes con más vectores y totales de memoria.
 */
import { useMemo, useState } from 'react';
import { computeEmbeddingKpis, type KpiPoint } from '@/lib/embedding-kpis';
import { ownerLabel } from '@/lib/embedding-graph';

function Panel({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="emb-kpi">
      <header className="emb-kpi__head">
        <span>{title}</span>
        {aside ? <span className="emb-kpi__aside">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

function Bars({ rows }: { rows: { key: string; label: string; count: number; color: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="emb-kpi__bars">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.count.toLocaleString('es')}`}>
          <span className="emb-kpi__bar-label">{r.label}</span>
          <span className="emb-kpi__bar-track">
            <span className="emb-kpi__bar-fill" style={{ width: `${(r.count / max) * 100}%`, background: r.color }} />
          </span>
          <span className="emb-kpi__bar-val">{r.count.toLocaleString('es')}</span>
        </li>
      ))}
    </ul>
  );
}

function DayColumns({ days }: { days: { day: string; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.count));
  const h = hover != null ? days[hover] : days[days.length - 1];
  return (
    <div>
      <div className="emb-kpi__days" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <span key={d.day} className="emb-kpi__day-hit" onMouseEnter={() => setHover(i)}>
            <span
              className="emb-kpi__day"
              style={{ height: `${Math.max(d.count ? 8 : 2, (d.count / max) * 100)}%`, opacity: hover == null || hover === i ? 1 : 0.45 }}
            />
          </span>
        ))}
      </div>
      <div className="emb-kpi__day-read">
        {h ? `${new Date(`${h.day}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' })} · ${h.count} memorias` : ''}
      </div>
    </div>
  );
}

export function EmbeddingKpisStrip({
  points,
  typeLabels,
  typeColor,
  agentName,
}: {
  points: KpiPoint[];
  typeLabels: Record<string, string>;
  typeColor: (type: string) => string;
  agentName: (agentId: string) => string;
}) {
  const k = useMemo(() => computeEmbeddingKpis(points), [points]);
  if (!points.length) return null;
  return (
    <div className="emb-kpis">
      <Panel title="Vectores por tipo" aside={`${points.length.toLocaleString('es')} total`}>
        <Bars rows={k.byType.map((t) => ({ key: t.type, label: typeLabels[t.type] ?? t.type, count: t.count, color: typeColor(t.type) }))} />
      </Panel>
      <Panel title="Memorias aprendidas / día" aside="14 días">
        <DayColumns days={k.memoriesPerDay} />
      </Panel>
      <Panel title="Memoria de clientes">
        <div className="emb-kpi__stats">
          <div><strong>{k.customersWithMemory}</strong><span>clientes recordados</span></div>
          <div><strong>{k.memories}</strong><span>memorias</span></div>
          <div><strong>{k.preferences}</strong><span>preferencias</span></div>
        </div>
      </Panel>
      <Panel title="Últimas memorias">
        {k.latestMemories.length ? (
          <ul className="emb-kpi__list">
            {k.latestMemories.map((m, i) => (
              <li key={i}>
                <span className="emb-kpi__dot" style={{ background: typeColor(m.type) }} />
                <span className="emb-kpi__list-main">{m.title}</span>
                <span className="emb-kpi__list-sub">{ownerLabel(m.owner) || agentName(m.agentId)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="emb-kpi__empty">Aún no hay memorias.</div>
        )}
      </Panel>
      <Panel title="Agentes con más vectores">
        <Bars rows={k.byAgent.map((a) => ({ key: a.agentId, label: agentName(a.agentId), count: a.count, color: '#f59e0b' }))} />
      </Panel>
    </div>
  );
}
