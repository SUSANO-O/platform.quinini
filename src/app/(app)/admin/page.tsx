'use client';

import { useEffect, useState } from 'react';
import { getHubUiBase } from '@/lib/hub-ui-url';
import { STATE } from '@/lib/brand-colors';
import Link from 'next/link';
import { Users, Boxes, TrendingUp, Clock, XCircle, CheckCircle, AlertTriangle, Ban, Activity, ShoppingBag, LayoutDashboard, Database, Cpu, Network, HardDrive } from '@/components/ui/icons';
import {
  Badge, Button, Callout, Card, CardHeader, ChipGroup, DataTable, Disclosure, Field, Input, PageHeader, ProgressBar, Select,
  StatCard, StatGrid, StatusPill, Toolbar, type Column,
} from '@/components/ui/atoms';

interface UserQuota {
  userId: string;
  email: string;
  plan: string;
  used: number;
  limit: number;
  percent: number;
}

interface Stats {
  totalUsers: number;
  totalWidgets: number;
  trialing: number;
  active: number;
  canceled: number;
  mrr: number;
  requestsThisMonth: number;
  usersOverQuota: number;
  usersNearQuota: number;
  totalCapacity: number;
  perUserRequests: UserQuota[];
}

interface PackRow {
  id: string;
  userId: string;
  email: string;
  packId: string;
  label: string;
  conversations: number;
  used: number;
  remaining: number;
  status: string;
  price: number;
  expiresAt: string;
  purchasedAt: string | null;
  stripeSessionId: string | null;
}

interface PacksData {
  totalRevenue: number;
  totalConversationsSold: number;
  totalPacks: number;
  packs: PackRow[];
}

interface ReminderResult {
  ok: boolean;
  dryRun: boolean;
  checkedSubscriptions: number;
  remindersFound: number;
  remindersSent: number;
  filters?: {
    kinds: Array<'trial' | 'renewal'>;
    plans: Array<'free' | 'solo' | 'team' | 'plus' | 'business' | 'enterprise'>;
    limit: number;
  };
  report?: Array<{ email: string; kind: 'trial' | 'renewal'; daysLeft: number }>;
  error?: string;
}

interface WidgetAnalyticsSupervision {
  subAgentsTotal: number;
  subAgentsActive: number;
  inventory: Array<{
    id: string;
    name: string;
    parentAgentId: string | null;
    parentName: string | null;
    userId: string;
    userEmail: string;
    status: string;
    hubSlug: string | null;
    syncStatus: string;
    updatedAt: string | null;
  }>;
}

interface WidgetAnalyticsPayload {
  supervision?: WidgetAnalyticsSupervision;
}

interface ServiceCheck {
  name: string;
  status: 'operational' | 'degraded' | 'down';
  latencyMs: number | null;
  message?: string;
}

interface SystemStatus {
  status: 'operational' | 'degraded' | 'down';
  timestamp: string;
  services: ServiceCheck[];
}

const SVC_STATUS_COLOR: Record<string, string> = {
  operational: STATE.success,
  degraded: STATE.warning,
  down: STATE.error,
};

const SVC_ICON: Record<string, React.ComponentType<{ size: number; style?: React.CSSProperties }>> = {
  'Plataforma': Cpu,
  'Base de datos': Database,
  'Procesamiento': Network,
  'Coordinación': Network,
  'Caché': HardDrive,
};


const PACK_STATUS: Record<string, string> = { active: 'Activo', exhausted: 'Agotado', expired: 'Vencido' };
const ALL_PLANS = ['free', 'solo', 'team', 'plus', 'business', 'enterprise'] as const;

export default function AdminPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [quotaFilter, setQuotaFilter] = useState<'all' | 'over' | 'near'>('all');
  const [packs, setPacks] = useState<PacksData | null>(null);
  const [packFilter, setPackFilter] = useState<'all' | 'active' | 'exhausted' | 'expired'>('all');
  const [sendingReminders, setSendingReminders] = useState(false);
  const [reminderResult, setReminderResult] = useState<ReminderResult | null>(null);
  const [reminderKinds, setReminderKinds] = useState<Array<'trial' | 'renewal'>>(['trial', 'renewal']);
  const [reminderPlans, setReminderPlans] = useState<Array<'free' | 'solo' | 'team' | 'plus' | 'business' | 'enterprise'>>(['free', 'solo', 'team', 'plus', 'business', 'enterprise']);
  const [reminderLimit, setReminderLimit] = useState(500);
  const [widgetAnalytics, setWidgetAnalytics] = useState<WidgetAnalyticsPayload | null>(null);
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    fetch('/api/admin/stats').then((r) => r.json()).then(setStats);
    fetch('/api/admin/packs').then((r) => r.ok ? r.json() : null).then((d) => d && setPacks(d));
    fetch('/api/admin/widget-analytics')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setWidgetAnalytics(d as WidgetAnalyticsPayload));
    fetch('/api/status').then((r) => r.ok ? r.json() : null).then((d) => d && setSysStatus(d));
  }, []);

  /** Misma base que dashboard MCP; enlaces del panel Admin solo exponen vars NEXT_PUBLIC_* en el cliente. */
  const hubUiBase = getHubUiBase();


  const filteredUsers = (stats?.perUserRequests ?? []).filter((u) => {
    if (quotaFilter === 'over') return u.limit !== -1 && u.percent >= 100;
    if (quotaFilter === 'near') return u.limit !== -1 && u.percent >= 80 && u.percent < 100;
    return true;
  });

  const runReminders = async (dryRun: boolean) => {
    setSendingReminders(true);
    setReminderResult(null);
    try {
      const r = await fetch('/api/admin/subscription-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dryRun,
          kinds: reminderKinds,
          plans: reminderPlans,
          limit: reminderLimit,
        }),
      });
      const data = await r.json();
      if (!r.ok) {
        setReminderResult({
          ok: false,
          dryRun,
          checkedSubscriptions: 0,
          remindersFound: 0,
          remindersSent: 0,
          error: data?.error || 'No se pudo ejecutar el envio de recordatorios.',
        });
        return;
      }
      setReminderResult(data as ReminderResult);
    } catch {
      setReminderResult({
        ok: false,
        dryRun,
        checkedSubscriptions: 0,
        remindersFound: 0,
        remindersSent: 0,
        error: 'Error de red al ejecutar recordatorios.',
      });
    } finally {
      setSendingReminders(false);
    }
  };

  const svcColor = (st: string) => SVC_STATUS_COLOR[st] ?? STATE.error;
  const shownPacks = (packs?.packs ?? []).filter((p) => packFilter === 'all' || p.status === packFilter);
  const capacityPct = stats && stats.totalCapacity > 0 ? (stats.requestsThisMonth / stats.totalCapacity) * 100 : 0;

  const quotaColumns: Column<UserQuota>[] = [
    { key: 'email', header: 'Usuario', cell: (u) => <span style={{ fontWeight: 500 }}>{u.email}</span> },
    { key: 'plan', header: 'Plan', cell: (u) => <Badge tone={u.plan === 'free' ? 'neutral' : 'info'}>{u.plan}</Badge> },
    { key: 'used', header: 'Usado', align: 'right', cell: (u) => <strong>{u.used.toLocaleString('es')}</strong> },
    { key: 'limit', header: 'Límite', align: 'right', hideOnMobile: true, cell: (u) => <span className="ui-text-muted">{u.limit === -1 ? '∞' : u.limit.toLocaleString('es')}</span> },
    { key: 'pct', header: 'Progreso', width: 180, cell: (u) => <ProgressBar percent={u.percent} /> },
  ];

  const packColumns: Column<PackRow>[] = [
    { key: 'email', header: 'Usuario', cell: (p) => p.email },
    { key: 'pack', header: 'Pack', cell: (p) => <span style={{ fontWeight: 600 }}>{p.label}</span> },
    {
      key: 'uso', header: 'Uso', width: 170,
      cell: (p) => <ProgressBar percent={p.conversations ? (p.used / p.conversations) * 100 : 0} label={`${p.used}/${p.conversations}`} />,
    },
    { key: 'estado', header: 'Estado', cell: (p) => <Badge tone={p.status === 'active' ? 'good' : p.status === 'exhausted' ? 'bad' : 'neutral'}>{PACK_STATUS[p.status] ?? p.status}</Badge> },
    { key: 'precio', header: 'Precio', align: 'right', cell: (p) => <strong>${p.price}</strong> },
    { key: 'compra', header: 'Comprado', hideOnMobile: true, cell: (p) => <span className="ui-text-muted">{p.purchasedAt ? new Date(p.purchasedAt).toLocaleDateString('es') : '—'}</span> },
    { key: 'vence', header: 'Vence', hideOnMobile: true, cell: (p) => <span className="ui-text-muted">{new Date(p.expiresAt).toLocaleDateString('es')}</span> },
  ];

  const subColumns: Column<WidgetAnalyticsSupervision['inventory'][number]>[] = [
    { key: 'name', header: 'Sub-agente', cell: (s) => <span style={{ fontWeight: 600 }}>{s.name}</span> },
    { key: 'padre', header: 'Padre', hideOnMobile: true, cell: (s) => <span className="ui-text-muted">{s.parentName ?? '—'}</span> },
    { key: 'user', header: 'Usuario', cell: (s) => s.userEmail },
    { key: 'estado', header: 'Estado', cell: (s) => <StatusPill status={s.status} /> },
    { key: 'sync', header: 'Sync hub', hideOnMobile: true, cell: (s) => <span className="ui-mono">{s.syncStatus}</span> },
    { key: 'upd', header: 'Actualizado', hideOnMobile: true, cell: (s) => <span className="ui-text-muted">{s.updatedAt ? new Date(s.updatedAt).toLocaleString('es') : '—'}</span> },
  ];

  return (
    <div>
      <PageHeader
        icon={<LayoutDashboard size={22} />}
        title="Resumen"
        subtitle={`Estado del negocio y de la plataforma · ${new Date().toLocaleDateString('es', { month: 'long', year: 'numeric' })}`}
        actions={
          sysStatus ? (
            <Badge tone={sysStatus.status === 'operational' ? 'good' : sysStatus.status === 'degraded' ? 'warn' : 'bad'}>
              {sysStatus.status === 'operational' ? 'Todo operativo' : sysStatus.status === 'degraded' ? 'Servicio degradado' : 'Servicio caído'}
            </Badge>
          ) : null
        }
      />

      {!stats ? (
        <div className="ui-table__state">Cargando cifras…</div>
      ) : (
        <>
          <StatGrid>
            <StatCard label="MRR estimado" value={`$${stats.mrr}`} icon={<TrendingUp size={16} />} tone="brand" />
            <StatCard label="Suscripciones activas" value={stats.active} icon={<CheckCircle size={16} />} tone="good" />
            <StatCard label="En prueba" value={stats.trialing} icon={<Clock size={16} />} tone={stats.trialing ? 'warn' : 'neutral'} />
            <StatCard label="Canceladas" value={stats.canceled} icon={<XCircle size={16} />} tone={stats.canceled ? 'bad' : 'neutral'} />
            <StatCard label="Usuarios" value={stats.totalUsers} icon={<Users size={16} />} />
            <StatCard label="Widgets" value={stats.totalWidgets} icon={<Boxes size={16} />} />
            <StatCard label="Conversaciones del mes" value={stats.requestsThisMonth.toLocaleString('es')} icon={<Activity size={16} />} />
            <StatCard label="Sobre el límite" value={stats.usersOverQuota} icon={<Ban size={16} />} tone={stats.usersOverQuota ? 'bad' : 'neutral'} />
            <StatCard label="Al 80 % o más" value={stats.usersNearQuota} icon={<AlertTriangle size={16} />} tone={stats.usersNearQuota ? 'warn' : 'neutral'} />
          </StatGrid>

          {stats.totalCapacity > 0 && (
            <Card style={{ marginTop: 14 }}>
              <CardHeader
                title="Capacidad usada este mes"
                subtitle={`${stats.requestsThisMonth.toLocaleString('es')} de ${stats.totalCapacity.toLocaleString('es')} conversaciones contratadas`}
              />
              <ProgressBar percent={capacityPct} tone="brand" />
            </Card>
          )}
        </>
      )}

      <section className="ui-section">
        <div className="ui-section__title">
          <div>
            <h2>Infraestructura</h2>
            {sysStatus && <p>Última verificación: {new Date(sysStatus.timestamp).toLocaleString('es')}</p>}
          </div>
        </div>
        {!sysStatus ? (
          <p className="ui-text-muted" style={{ fontSize: 13 }}>Verificando servicios…</p>
        ) : (
          <div className="ui-svc-grid">
            {sysStatus.services.map((svc) => {
              const Icon = SVC_ICON[svc.name] ?? Activity;
              const c = svcColor(svc.status);
              return (
                <div key={svc.name} className="ui-svc" title={svc.message}>
                  <Icon size={15} style={{ color: c }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ui-svc__name">{svc.name}</div>
                    <div className="ui-svc__meta">{svc.latencyMs != null ? `${svc.latencyMs} ms` : svc.message ?? '—'}</div>
                  </div>
                  <span className="ui-svc__dot" style={{ background: c, boxShadow: svc.status === 'operational' ? `0 0 6px ${c}` : undefined }} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {stats && (
        <section className="ui-section">
          <div className="ui-section__title">
            <div>
              <h2>Cuotas por usuario</h2>
              <p>Top 50 por conversaciones usadas este mes</p>
            </div>
            <ChipGroup
              label="Filtrar cuotas"
              value={quotaFilter}
              onChange={setQuotaFilter}
              options={[{ value: 'all', label: 'Todos' }, { value: 'over', label: 'Sobre el límite' }, { value: 'near', label: 'Al 80 %+' }]}
            />
          </div>
          <DataTable columns={quotaColumns} rows={filteredUsers} rowKey={(u) => u.userId} empty="No hay usuarios en esta categoría este mes." />
        </section>
      )}

      {packs && (
        <section className="ui-section">
          <div className="ui-section__title">
            <div>
              <h2>Packs de conversaciones</h2>
              <p>Últimos 200 · más recientes primero</p>
            </div>
            <ChipGroup
              label="Filtrar packs"
              value={packFilter}
              onChange={setPackFilter}
              options={[{ value: 'all', label: 'Todos' }, { value: 'active', label: 'Activos' }, { value: 'exhausted', label: 'Agotados' }, { value: 'expired', label: 'Vencidos' }]}
            />
          </div>
          <StatGrid>
            <StatCard label="Packs vendidos" value={packs.totalPacks} icon={<ShoppingBag size={16} />} />
            <StatCard label="Ingresos por packs" value={`$${packs.totalRevenue}`} icon={<TrendingUp size={16} />} tone="good" />
            <StatCard label="Conversaciones vendidas" value={packs.totalConversationsSold.toLocaleString('es')} icon={<Activity size={16} />} />
          </StatGrid>
          <div style={{ height: 12 }} />
          <DataTable columns={packColumns} rows={shownPacks} rowKey={(p) => p.id} empty="No hay packs en esta categoría." />
        </section>
      )}

      {widgetAnalytics?.supervision && (
        <section className="ui-section">
          <div className="ui-section__title">
            <div>
              <h2>Sub-agentes</h2>
              <p>{widgetAnalytics.supervision.subAgentsActive} activos de {widgetAnalytics.supervision.subAgentsTotal}. Trazas y tools en AgentFlowhub → Granja → Supervisión.</p>
            </div>
            <div className="ui-row">
              <Link href="/admin/sub-agents" className="ui-btn ui-btn--secondary ui-btn--sm">Panel sub-agentes</Link>
              {hubUiBase ? (
                <a href={`${hubUiBase}/agents/farm`} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn--ghost ui-btn--sm">Granja en Hub ↗</a>
              ) : null}
            </div>
          </div>
          <DataTable
            columns={subColumns}
            rows={widgetAnalytics.supervision.inventory}
            rowKey={(s) => s.id}
            empty="Aún no hay sub-agentes registrados."
          />
        </section>
      )}

      <section className="ui-section">
        <Disclosure title="Recordatorios de vencimiento" subtitle="Avisos de fin de prueba y renovación a 15, 7, 3, 1 y 0 días. Herramienta manual: prueba primero en simulación.">
          <Toolbar>
            <Field label="Tipo">
              {(id) => (
                <Select
                  id={id}
                  value={reminderKinds.length === 2 ? 'both' : reminderKinds[0]}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'both') setReminderKinds(['trial', 'renewal']);
                    else if (v === 'trial' || v === 'renewal') setReminderKinds([v]);
                  }}
                >
                  <option value="both">Prueba + renovación</option>
                  <option value="trial">Solo fin de prueba</option>
                  <option value="renewal">Solo renovación</option>
                </Select>
              )}
            </Field>
            <Field label="Planes">
              {(id) => (
                <Select
                  id={id}
                  value={reminderPlans.length === ALL_PLANS.length ? 'all' : reminderPlans[0]}
                  onChange={(e) => {
                    const v = e.target.value as 'all' | (typeof ALL_PLANS)[number];
                    setReminderPlans(v === 'all' ? [...ALL_PLANS] : [v]);
                  }}
                >
                  <option value="all">Todos</option>
                  {ALL_PLANS.map((p) => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Lote">
              {(id) => (
                <Input
                  id={id} type="number" min={1} max={5000} value={reminderLimit} style={{ width: 96 }}
                  onChange={(e) => setReminderLimit(Math.max(1, Math.min(5000, Number(e.target.value) || 1)))}
                />
              )}
            </Field>
            <Button onClick={() => runReminders(true)} loading={sendingReminders}>Simular</Button>
            <Button variant="primary" onClick={() => runReminders(false)} disabled={sendingReminders}>Enviar ahora</Button>
          </Toolbar>
          {reminderResult && (
            reminderResult.ok ? (
              <Callout tone="good">
                <strong>{reminderResult.dryRun ? 'Simulación lista' : 'Envío completado'}</strong> · revisadas {reminderResult.checkedSubscriptions} suscripciones · detectadas {reminderResult.remindersFound} · enviadas {reminderResult.remindersSent}
              </Callout>
            ) : (
              <Callout tone="warn">{reminderResult.error || 'No se pudo ejecutar la acción.'}</Callout>
            )
          )}
        </Disclosure>
      </section>
    </div>
  );
}
