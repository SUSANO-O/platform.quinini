'use client';

/**
 * Panel de admin — Leads del onboarding (/crear).
 * Lista los leads capturados y permite convertirlos en cuenta + agente (Opción A):
 * ventas elige el correo y el plan vendido, y el servidor provisiona todo desde la data del lead.
 */

import { DEMO_DAY_PRESETS, DEMO_DAYS_MIN, DEMO_DAYS_MAX } from '@/lib/admin-demo-plan';
import { useEffect, useMemo, useState, useCallback } from 'react';
import { RefreshCw, UserPlus } from '@/components/ui/icons';
import {
  Button, Callout, Chip, ChipGroup, DataTable, Field, Input, Modal, PageHeader, Select, StatCard, StatGrid, StatusPill, Toolbar,
  type Column,
} from '@/components/ui/atoms';
import { toast } from 'sonner';

interface LeadRow {
  _id: string;
  status: string;
  businessName?: string;
  businessType?: string;
  goal?: string;
  whatsapp?: string;
  website?: string;
  agentName?: string;
  createdAt?: string;
  userId?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  agentId?: string;
  existingAccount?: boolean;
}

const PLANS = ['solo', 'team', 'plus', 'business', 'enterprise'];

const STATUS_FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'pending', label: 'Por activar' },
  { value: 'converted', label: 'Convertidos' },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]['value'];

export default function AdminLeadsPage() {
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<LeadRow | null>(null);
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState('plus');
  const [mode, setMode] = useState<'sale' | 'demo'>('sale');
  const [demoDays, setDemoDays] = useState(14);
  const [converting, setConverting] = useState(false);
  const [result, setResult] = useState<{ setPasswordUrl?: string; embedSnippet?: string; agentName?: string } | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/leads');
      const d = await r.json();
      setLeads(Array.isArray(d.leads) ? d.leads : []);
    } catch {
      toast.error('No se pudieron cargar los leads.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const convert = useCallback(async () => {
    if (!active) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Correo inválido.');
      return;
    }
    setConverting(true);
    try {
      const r = await fetch(`/api/admin/leads/${active._id}/convert`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, plan, displayName: active.businessName, demoDays: mode === 'demo' ? demoDays : 0 }),
      });
      const d = await r.json();
      if (!r.ok && r.status !== 207) {
        toast.error(d.error ?? 'No se pudo convertir el lead.');
      } else {
        toast.success('Lead convertido: cuenta + agente + widget creados.');
        setResult({ setPasswordUrl: d.setPasswordUrl, embedSnippet: d.embedSnippet, agentName: d.agentName });
        if (d.existingUser) toast.success('Plan asignado a la cuenta existente.');
        setActive(null);
        setEmail('');
        setPlan('plus');
        setMode('sale');
        setDemoDays(14);
        load();
      }
    } catch {
      toast.error('Error de red al convertir.');
    } finally {
      setConverting(false);
    }
  }, [active, email, plan, mode, demoDays, load]);

  const pendingCount = leads.filter((l) => l.status !== 'converted').length;
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leads.filter((l) => {
      if (filter === 'pending' && l.status === 'converted') return false;
      if (filter === 'converted' && l.status !== 'converted') return false;
      if (!needle) return true;
      return [l.businessName, l.email, l.contactName, l.agentName, l.phone, l.whatsapp]
        .some((v) => (v ?? '').toLowerCase().includes(needle));
    });
  }, [leads, filter, q]);

  const columns: Column<LeadRow>[] = [
    {
      key: 'negocio',
      header: 'Negocio',
      cell: (l) => (
        <div>
          <div style={{ fontWeight: 600 }}>{l.businessName || '—'}</div>
          <div className="ui-text-faint">{[l.businessType, l.goal].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
    },
    {
      key: 'cuenta',
      header: 'Contacto',
      cell: (l) =>
        l.email ? (
          <div>
            {l.contactName ? <div>{l.contactName}</div> : null}
            <div>{l.email}</div>
            <div className="ui-text-faint" style={l.existingAccount ? { color: '#d97706' } : undefined}>
              {l.existingAccount ? 'ya tenía cuenta' : l.userId ? 'cuenta creada · agente pausado hasta activar' : 'sin cuenta'}
            </div>
          </div>
        ) : (
          <span className="ui-text-muted">—</span>
        ),
    },
    { key: 'wa', header: 'WhatsApp', hideOnMobile: true, cell: (l) => l.phone || l.whatsapp || <span className="ui-text-muted">—</span> },
    { key: 'agente', header: 'Agente', hideOnMobile: true, cell: (l) => l.agentName || <span className="ui-text-muted">—</span> },
    { key: 'estado', header: 'Estado', cell: (l) => <StatusPill status={l.status} /> },
    {
      key: 'fecha',
      header: 'Fecha',
      hideOnMobile: true,
      cell: (l) => (l.createdAt ? new Date(l.createdAt).toLocaleDateString('es') : '—'),
    },
    {
      key: 'accion',
      header: '',
      align: 'right',
      cell: (l) =>
        l.status !== 'converted' ? (
          <Button size="sm" variant="primary" onClick={() => { setActive(l); setEmail(l.email ?? ''); }}>
            {l.userId ? 'Activar' : 'Convertir'}
          </Button>
        ) : (
          <span className="ui-text-faint">✓ activo</span>
        ),
    },
  ];

  const closeConvert = () => { if (!converting) setActive(null); };

  return (
    <div>
      <PageHeader
        icon={<UserPlus size={22} />}
        title="Leads del onboarding"
        subtitle="Personas que armaron su agente en /crear. Actívalos con un plan vendido o una demo de prueba."
        actions={<Button onClick={load} loading={loading} icon={<RefreshCw size={15} />}>Actualizar</Button>}
      />

      <StatGrid>
        <StatCard label="Leads totales" value={leads.length} />
        <StatCard label="Por activar" value={pendingCount} tone={pendingCount ? 'warn' : 'neutral'} />
        <StatCard label="Convertidos" value={leads.length - pendingCount} tone="good" />
      </StatGrid>

      <div style={{ height: 18 }} />
      <Toolbar>
        <ChipGroup label="Filtrar por estado" value={filter} onChange={setFilter} options={STATUS_FILTERS} />
        <div style={{ flex: '1 1 240px', maxWidth: 360 }}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar negocio, correo, agente…" aria-label="Buscar leads" />
        </div>
      </Toolbar>

      <DataTable
        columns={columns}
        rows={shown}
        rowKey={(l) => l._id}
        loading={loading}
        empty={leads.length ? 'Ningún lead coincide con el filtro.' : 'Aún no hay leads. Se crean cuando alguien completa el quiz en /crear.'}
      />

      <Modal
        open={!!active}
        onClose={closeConvert}
        title={active?.userId ? 'Activar lead' : 'Convertir lead → cuenta + agente'}
        subtitle={active ? `${active.businessName || 'Negocio'} · agente “${active.agentName || '—'}”` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={closeConvert} disabled={converting}>Cancelar</Button>
            <Button variant="primary" onClick={convert} loading={converting}>
              {converting ? 'Guardando…' : mode === 'demo' ? `Activar demo ${demoDays} días` : active?.userId ? 'Asignar plan y activar' : 'Crear cuenta + agente'}
            </Button>
          </>
        }
      >
        {active?.userId ? (
          <Callout tone="good">Ya tiene cuenta ({active.email}). Solo se le asigna el plan y se activa su agente.</Callout>
        ) : (
          <Callout>Se creará la cuenta, su suscripción y su agente (con el conocimiento de su web si el plan lo permite).</Callout>
        )}
        <Field label="Correo del cliente">
          {(id) => (
            <Input id={id} readOnly={Boolean(active?.userId)} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@empresa.com" type="email" autoFocus />
          )}
        </Field>
        <Field label="Plan">
          {(id) => (
            <Select id={id} value={plan} onChange={(e) => setPlan(e.target.value)}>
              {PLANS.map((p) => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
            </Select>
          )}
        </Field>
        <div className="ui-field">
          <span className="ui-field__label">Tipo de alta</span>
          <ChipGroup label="Tipo de alta" value={mode} onChange={setMode} options={[{ value: 'sale', label: 'Venta' }, { value: 'demo', label: 'Demo' }]} />
        </div>
        {mode === 'demo' && (
          <div className="ui-field">
            <span className="ui-field__label">Días de demo</span>
            <div className="ui-row">
              {DEMO_DAY_PRESETS.map((d) => (
                <Chip key={d} active={demoDays === d} onClick={() => setDemoDays(d)}>{d} días</Chip>
              ))}
              <Input
                type="number" min={DEMO_DAYS_MIN} max={DEMO_DAYS_MAX} value={demoDays}
                onChange={(e) => setDemoDays(Math.max(DEMO_DAYS_MIN, Math.min(DEMO_DAYS_MAX, Number(e.target.value) || DEMO_DAYS_MIN)))}
                style={{ width: 90 }} aria-label="Días de demo"
              />
            </div>
            <p className="ui-field__hint">
              Plan {plan} gratis hasta el {new Date(Date.now() + demoDays * 86_400_000).toLocaleDateString('es')}. Al vencer pasa a Free (no se borra nada).
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={!!result}
        onClose={() => setResult(null)}
        size="lg"
        title="✓ Cliente listo"
        subtitle={`Se creó la cuenta, el agente “${result?.agentName ?? ''}” y su widget. Comparte esto con el cliente:`}
        footer={<Button variant="primary" onClick={() => setResult(null)}>Cerrar</Button>}
      >
        {result?.setPasswordUrl ? (
          <Field label="1. Enlace para que ponga su contraseña">
            {(id) => (
              <div className="ui-row" style={{ flexWrap: 'nowrap' }}>
                <Input id={id} readOnly value={result.setPasswordUrl} className="ui-mono" />
                <Button onClick={() => { navigator.clipboard?.writeText(result.setPasswordUrl ?? ''); toast.message('Enlace copiado'); }}>Copiar</Button>
              </div>
            )}
          </Field>
        ) : null}
        {result?.embedSnippet ? (
          <Field label="2. Código del widget para su web">
            {(id) => (
              <>
                <textarea id={id} readOnly value={result.embedSnippet} className="ui-input ui-mono" style={{ height: 120, resize: 'vertical' }} />
                <div><Button size="sm" onClick={() => { navigator.clipboard?.writeText(result.embedSnippet ?? ''); toast.message('Código del widget copiado'); }}>Copiar código</Button></div>
              </>
            )}
          </Field>
        ) : null}
      </Modal>
    </div>
  );
}
