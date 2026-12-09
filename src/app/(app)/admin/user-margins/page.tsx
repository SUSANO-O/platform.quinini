'use client';

import { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown, AlertTriangle, Users, DollarSign, RefreshCw } from '@/components/ui/icons';
import {
  Badge, Button, Callout, ChipGroup, DataTable, Field, Input, PageHeader, ProgressBar, Select, StatCard, StatGrid, Toolbar,
  type Column, type StatusTone,
} from '@/components/ui/atoms';

interface UserMarginRow {
  userId: string;
  email: string;
  displayName: string;
  plan: string;
  planLabel: string;
  status: string;
  monthsCovered: number;
  conversations: number;
  conversationsLimit: number;
  utilizationPct: number;
  totalTokens: number;
  llmCostUsd: number;
  monthlyPriceUsd: number;
  periodPriceUsd: number;
  marginUsd: number;
  marginPct: number;
  risk: 'ok' | 'thin' | 'loss' | 'free' | 'enterprise';
}

interface Response {
  ok: boolean;
  period: { from: string; to: string; months: string[]; monthsCovered: number };
  summary: { totalUsers: number; losing: number; thin: number; ok: number; totalRevenue: number; totalCost: number; totalMargin: number };
  rows: UserMarginRow[];
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function nMonthsAgo(n: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - n);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const RISK: Record<UserMarginRow['risk'], { tone: StatusTone; label: string }> = {
  loss: { tone: 'bad', label: 'Pérdida' },
  thin: { tone: 'warn', label: 'Margen bajo' },
  ok: { tone: 'good', label: 'Saludable' },
  free: { tone: 'neutral', label: 'Free' },
  enterprise: { tone: 'info', label: 'Enterprise' },
};

const RISK_FILTERS = [
  { value: '', label: 'Todos' },
  { value: 'loss', label: 'En pérdida' },
  { value: 'thin', label: 'Margen bajo' },
  { value: 'ok', label: 'Saludables' },
] as const;

function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return `$${n.toFixed(0)}`;
  if (Math.abs(n) >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(3)}`;
}

function fmtTokens(n: number): string {
  if (n > 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n > 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

export default function UserMarginsPage() {
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [from, setFrom] = useState(nMonthsAgo(0));
  const [to, setTo] = useState(currentMonth());
  const [plan, setPlan] = useState('');
  const [riskFilter, setRiskFilter] = useState<'' | UserMarginRow['risk']>('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ from, to });
      if (plan) p.set('plan', plan);
      const r = await fetch(`/api/admin/user-margins?${p}`);
      // Respuesta vacía o no-JSON (p. ej. 500 del servidor): mensaje claro en vez de "Unexpected end of JSON input".
      const d = (await r.json().catch(() => null)) as (Response & { error?: string }) | null;
      if (!r.ok || !d?.ok) throw new Error(d?.error || `No se pudo calcular el margen (HTTP ${r.status}).`);
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const rows = data?.rows ?? [];
  const visibleRows = riskFilter ? rows.filter((r) => r.risk === riskFilter) : rows;
  const sum = data?.summary;

  const columns: Column<UserMarginRow>[] = [
    {
      key: 'user', header: 'Usuario',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.displayName || r.email}</div>
          {r.displayName ? <div className="ui-text-faint">{r.email}</div> : null}
        </div>
      ),
    },
    {
      key: 'plan', header: 'Plan',
      cell: (r) => (
        <div>
          <div>{r.planLabel}</div>
          <div className="ui-text-faint">${r.monthlyPriceUsd}/mes</div>
        </div>
      ),
    },
    { key: 'risk', header: 'Estado', cell: (r) => <Badge tone={RISK[r.risk].tone}>{RISK[r.risk].label}</Badge> },
    {
      key: 'uso', header: 'Uso del plan', width: 170, hideOnMobile: true,
      cell: (r) =>
        r.conversationsLimit > 0 ? (
          <ProgressBar percent={r.utilizationPct} label={`${r.conversations.toLocaleString('es')} conv`} />
        ) : (
          <span className="ui-text-muted">{r.conversations.toLocaleString('es')} conv · sin límite</span>
        ),
    },
    { key: 'tokens', header: 'Tokens', align: 'right', hideOnMobile: true, cell: (r) => <span className="ui-text-muted">{fmtTokens(r.totalTokens)}</span> },
    { key: 'cost', header: 'Costo LLM', align: 'right', cell: (r) => fmtUsd(r.llmCostUsd) },
    { key: 'rev', header: 'Ingreso', align: 'right', hideOnMobile: true, cell: (r) => fmtUsd(r.periodPriceUsd) },
    {
      key: 'margin', header: 'Margen', align: 'right',
      cell: (r) => (
        <div>
          <strong style={{ color: r.marginUsd >= 0 ? '#16a34a' : '#dc2626' }}>{fmtUsd(r.marginUsd)}</strong>
          <div className="ui-text-faint">{r.periodPriceUsd > 0 && Number.isFinite(r.marginPct) ? `${r.marginPct.toFixed(1)}%` : '—'}</div>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        icon={<DollarSign size={22} />}
        title="Margen por usuario"
        subtitle="Precio del plan menos el costo real de IA de cada cliente. Los que pierden dinero aparecen primero."
      />

      <Toolbar>
        <Field label="Desde">
          {(id) => <Input id={id} type="month" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />}
        </Field>
        <Field label="Hasta">
          {(id) => <Input id={id} type="month" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />}
        </Field>
        <Field label="Plan">
          {(id) => (
            <Select id={id} value={plan} onChange={(e) => setPlan(e.target.value)} style={{ width: 140 }}>
              <option value="">Todos</option>
              <option value="solo">Solo</option>
              <option value="team">Team</option>
              <option value="plus">Plus</option>
              <option value="business">Business</option>
              <option value="enterprise">Enterprise</option>
              <option value="free">Free</option>
            </Select>
          )}
        </Field>
        <Button variant="primary" onClick={() => void load()} loading={loading} icon={<RefreshCw size={15} />}>
          {loading ? 'Calculando…' : 'Calcular'}
        </Button>
      </Toolbar>

      {error && <div style={{ marginBottom: 14 }}><Callout tone="warn">{error}</Callout></div>}

      {sum && (
        <StatGrid>
          <StatCard label="Ingresos" value={fmtUsd(sum.totalRevenue)} icon={<DollarSign size={16} />} tone="brand" />
          <StatCard label="Costo de IA" value={fmtUsd(sum.totalCost)} icon={<TrendingDown size={16} />} />
          <StatCard label="Margen total" value={fmtUsd(sum.totalMargin)} icon={<TrendingUp size={16} />} tone={sum.totalMargin >= 0 ? 'good' : 'bad'} />
          <StatCard label="Clientes" value={sum.totalUsers} icon={<Users size={16} />} />
          <StatCard label="En pérdida" value={sum.losing} icon={<AlertTriangle size={16} />} tone={sum.losing ? 'bad' : 'neutral'} />
          <StatCard label="Margen bajo" value={sum.thin} icon={<AlertTriangle size={16} />} tone={sum.thin ? 'warn' : 'neutral'} />
        </StatGrid>
      )}

      <div style={{ height: 18 }} />
      <Toolbar>
        <ChipGroup label="Filtrar por estado" value={riskFilter} onChange={(v) => setRiskFilter(v as '' | UserMarginRow['risk'])} options={RISK_FILTERS} />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={visibleRows}
        rowKey={(r) => r.userId}
        loading={loading && !data}
        empty={rows.length ? 'Ningún cliente en este filtro.' : 'No hay clientes con suscripción activa en este período.'}
      />

      <p className="ui-text-faint" style={{ marginTop: 12, lineHeight: 1.5 }}>
        Margen = precio del plan × meses − costo de IA realista del período (el mayor entre la tarifa del modelo y el promedio de la factura de GCP, sin créditos).
      </p>
    </div>
  );
}
