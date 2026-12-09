'use client';

import { useEffect, useState, useCallback } from 'react';
import { Search, ChevronLeft, ChevronRight, RefreshCw, UserRound, CreditCard, ShieldOff, Users, Lock, MoreHorizontal } from '@/components/ui/icons';
import {
  Badge, Button, ChipGroup, DataTable, Field, Input, Menu, Modal, PageHeader, Select, StatusPill, Toolbar,
  type Column,
} from '@/components/ui/atoms';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/hooks/use-auth';
import { SubscriptionManagerModal } from '@/components/admin/subscription-manager-modal';
import { AdminLandingAccessLockControl } from '@/components/admin/landing-access-lock-control';

interface UserRow {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  createdAt: string;
  widgets: number;
  agents: number;
  requestsThisMonth: number;
  status: string;
  plan: string;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  periodEnd: number;
  allowedModelProviders?: string[];
  landingAccessLockEnabled?: boolean;
  landingAccessCode?: string | null;
}

const PROVIDER_OPTIONS = ['google', 'vertex', 'huggingface', 'openai', 'anthropic', 'deepseek'] as const;

const FILTERS = [
  { value: '', label: 'Todos' },
  { value: 'trialing', label: 'En prueba' },
  { value: 'active', label: 'Activos' },
  { value: 'canceled', label: 'Cancelados' },
] as const;

function compact(n: number) {
  return n > 999 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingPolicyUid, setSavingPolicyUid] = useState<string | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<string | null>(null);
  const [impersonating, setImpersonating] = useState(false);
  const [subModalUid, setSubModalUid] = useState<string | null>(null);
  const subModalUser = subModalUid ? users.find(u => u.uid === subModalUid) : null;
  const [reset2faTarget, setReset2faTarget] = useState<string | null>(null);
  const [resetting2fa, setResetting2fa] = useState(false);
  const [lockDrafts, setLockDrafts] = useState<Record<string, string>>({});
  const [savingLockUid, setSavingLockUid] = useState<string | null>(null);
  /** Usuario cuyo acceso (candado landing + proveedores IA) se edita en el modal. */
  const [accessUid, setAccessUid] = useState<string | null>(null);
  const accessUser = accessUid ? users.find((u) => u.uid === accessUid) : null;

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (search) params.set('search', search);
    if (filter) params.set('status', filter);
    const res = await fetch(`/api/admin/users?${params}`);
    const data = await res.json();
    setUsers(data.users || []);
    setTotal(data.total || 0);
    setPages(data.pages || 1);
    setLoading(false);
  }, [page, search, filter]);

  useEffect(() => { load(); }, [load]);

  async function impersonate(uid: string) {
    setImpersonating(true);
    const res = await fetch('/api/admin/impersonate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: uid }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    setImpersonating(false);
    setImpersonateTarget(null);
    if (!res.ok) {
      toast.error(data.error || 'No se pudo suplantar.');
      return;
    }
    window.location.href = '/dashboard';
  }

  async function reset2FA(uid: string) {
    setResetting2fa(true);
    const res = await fetch(`/api/admin/users/${uid}/2fa`, { method: 'DELETE' });
    const d = await res.json().catch(() => ({})) as { error?: string };
    setResetting2fa(false);
    setReset2faTarget(null);
    if (!res.ok) { toast.error(d.error || 'No se pudo resetear el 2FA.'); return; }
    toast.success('2FA desactivado. El usuario puede iniciar sesión sin código.');
  }

  async function saveProviderPolicy(uid: string, providers: string[]) {
    setSavingPolicyUid(uid);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid, allowedModelProviders: providers }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(data.error || 'No se pudo guardar la política de proveedores.');
        return;
      }
      toast.success('Política de proveedores actualizada');
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, allowedModelProviders: providers } : u)));
    } finally {
      setSavingPolicyUid(null);
    }
  }

  async function patchLandingLock(
    uid: string,
    payload: { enabled?: boolean; regenerate?: boolean; accessCode?: string },
  ) {
    setSavingLockUid(uid);
    try {
      const res = await fetch(`/api/admin/users/${uid}/landing-access-lock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        landingAccessLockEnabled?: boolean;
        landingAccessCode?: string | null;
      };
      if (!res.ok) {
        toast.error(data.error || 'No se pudo actualizar el candado.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.uid === uid
        ? {
          ...u,
          landingAccessLockEnabled: data.landingAccessLockEnabled,
          landingAccessCode: data.landingAccessCode ?? null,
        }
        : u)));
      if (data.landingAccessCode) {
        setLockDrafts((prev) => ({ ...prev, [uid]: data.landingAccessCode! }));
      } else {
        setLockDrafts((prev) => {
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      }
      toast.success('Candado landing actualizado');
    } finally {
      setSavingLockUid(null);
    }
  }

  const columns: Column<UserRow>[] = [
    {
      key: 'user',
      header: 'Usuario',
      cell: (u) => (
        <div style={{ minWidth: 0 }}>
          <div className="ui-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 280 }}>{u.email}</span>
            {u.role === 'admin' && <Badge tone="info">admin</Badge>}
            {u.landingAccessLockEnabled && <span title="Candado de landing activo"><Lock size={12} /></span>}
          </div>
          {u.displayName && <div className="ui-text-faint">{u.displayName}</div>}
        </div>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      cell: (u) => (
        <div>
          <StatusPill status={u.status === 'no_sub' ? 'Sin suscripción' : u.status} />
          {u.status === 'trialing' && (
            <div className="ui-text-faint" style={u.trialDaysRemaining <= 1 ? { color: '#dc2626' } : undefined}>
              {u.trialDaysRemaining === 0 ? 'Último día' : `${u.trialDaysRemaining} d restantes`}
            </div>
          )}
        </div>
      ),
    },
    { key: 'plan', header: 'Plan', cell: (u) => <span style={{ textTransform: 'capitalize' }}>{u.plan}</span> },
    { key: 'widgets', header: 'Widgets', align: 'right', hideOnMobile: true, cell: (u) => <span className={u.widgets ? '' : 'ui-text-muted'}>{u.widgets}</span> },
    { key: 'agents', header: 'Agentes', align: 'right', hideOnMobile: true, cell: (u) => <span className={u.agents ? '' : 'ui-text-muted'}>{u.agents}</span> },
    { key: 'req', header: 'Req/mes', align: 'right', hideOnMobile: true, cell: (u) => <span className={u.requestsThisMonth ? '' : 'ui-text-muted'}>{compact(u.requestsThisMonth)}</span> },
    {
      key: 'alta',
      header: 'Registro',
      hideOnMobile: true,
      cell: (u) => <span className="ui-text-muted" style={{ whiteSpace: 'nowrap' }}>{new Date(u.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}</span>,
    },
    {
      key: 'acciones',
      header: '',
      align: 'right',
      cell: (u) =>
        u.role === 'admin' || u.uid === currentUser?.uid ? null : (
          <Menu
            label={`Acciones de ${u.email}`}
            trigger={<MoreHorizontal size={18} />}
            items={[
              { label: 'Gestionar suscripción', icon: <CreditCard size={15} />, onSelect: () => setSubModalUid(u.uid) },
              { label: 'Suplantar', icon: <UserRound size={15} />, onSelect: () => setImpersonateTarget(u.uid) },
              { label: 'Acceso y proveedores IA', icon: <Lock size={15} />, onSelect: () => setAccessUid(u.uid) },
              { label: 'Desactivar 2FA', icon: <ShieldOff size={15} />, danger: true, onSelect: () => setReset2faTarget(u.uid) },
            ]}
          />
        ),
    },
  ];

  return (
    <div>
      {subModalUid && subModalUser && (
        <SubscriptionManagerModal
          userId={subModalUid}
          userEmail={subModalUser.email}
          onClose={() => setSubModalUid(null)}
          onSaved={(plan, status) => {
            setUsers(prev => prev.map(u => u.uid === subModalUid ? { ...u, plan, status } : u));
            toast.success('Suscripción actualizada');
          }}
        />
      )}

      <ConfirmDialog
        open={reset2faTarget !== null}
        title="Desactivar 2FA del usuario"
        description="¿Desactivar la autenticación en dos pasos para este usuario? Podrá iniciar sesión solo con email y contraseña hasta que lo reactive."
        confirmLabel="Desactivar 2FA"
        loading={resetting2fa}
        onConfirm={() => reset2faTarget && void reset2FA(reset2faTarget)}
        onCancel={() => setReset2faTarget(null)}
      />

      <ConfirmDialog
        open={impersonateTarget !== null}
        title="Suplantar usuario"
        description="¿Abrir el dashboard como este usuario? Podrás ver su cuenta como si hubieras iniciado sesión con él."
        confirmLabel="Suplantar"
        loading={impersonating}
        onConfirm={() => impersonateTarget && void impersonate(impersonateTarget)}
        onCancel={() => setImpersonateTarget(null)}
      />
      <PageHeader
        icon={<Users size={22} />}
        title="Usuarios"
        subtitle={`${total} usuarios registrados`}
        actions={<Button onClick={load} loading={loading} icon={<RefreshCw size={15} />}>Actualizar</Button>}
      />

      <Toolbar>
        <div style={{ flex: '1 1 240px', maxWidth: 340, position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted-foreground)', pointerEvents: 'none' }} />
          <Input
            style={{ paddingLeft: 30 }}
            placeholder="Buscar por correo…"
            aria-label="Buscar usuarios"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <ChipGroup
          label="Filtrar por estado"
          value={filter as (typeof FILTERS)[number]['value']}
          onChange={(v) => { setFilter(v); setPage(1); }}
          options={FILTERS}
        />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={users}
        rowKey={(u) => u.uid}
        loading={loading}
        empty="No hay usuarios con ese filtro."
      />

      {pages > 1 && (
        <div className="ui-row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <Button size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label="Página anterior" icon={<ChevronLeft size={14} />} />
          <span className="ui-text-muted" style={{ fontSize: 13 }}>Página {page} de {pages}</span>
          <Button size="sm" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages} aria-label="Página siguiente" icon={<ChevronRight size={14} />} />
        </div>
      )}

      <Modal
        open={!!accessUser}
        onClose={() => setAccessUid(null)}
        title="Acceso del usuario"
        subtitle={accessUser?.email}
        footer={<Button variant="primary" onClick={() => setAccessUid(null)}>Listo</Button>}
      >
        {accessUser && (
          <>
            <Field label="Proveedores de IA permitidos" hint="Limita qué modelos puede usar en sus agentes.">
              {(id) => (
                <Select
                  id={id}
                  value={(accessUser.allowedModelProviders ?? []).join(',')}
                  disabled={savingPolicyUid === accessUser.uid}
                  onChange={(e) => {
                    const value = e.target.value;
                    void saveProviderPolicy(accessUser.uid, value ? value.split(',').filter(Boolean) : []);
                  }}
                >
                  <option value="">Todos los proveedores</option>
                  {PROVIDER_OPTIONS.map((p) => <option key={p} value={p}>Solo {p}</option>)}
                  <option value="google,vertex">Solo google + vertex</option>
                </Select>
              )}
            </Field>
            <div className="ui-field">
              <span className="ui-field__label">Candado de la landing</span>
              <AdminLandingAccessLockControl
                enabled={Boolean(accessUser.landingAccessLockEnabled)}
                accessCode={lockDrafts[accessUser.uid] ?? accessUser.landingAccessCode ?? ''}
                saving={savingLockUid === accessUser.uid}
                onToggle={(enabled) => void patchLandingLock(accessUser.uid, { enabled, regenerate: enabled && !accessUser.landingAccessCode })}
                onRegenerate={() => void patchLandingLock(accessUser.uid, { enabled: true, regenerate: true })}
                onCodeChange={(code) => setLockDrafts((prev) => ({ ...prev, [accessUser.uid]: code }))}
                onSaveCode={() => void patchLandingLock(accessUser.uid, {
                  enabled: true,
                  accessCode: lockDrafts[accessUser.uid] ?? accessUser.landingAccessCode ?? '',
                })}
              />
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
