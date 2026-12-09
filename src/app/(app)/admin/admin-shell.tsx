'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useAuthSplashLoading } from '@/hooks/use-auth-splash-loading';
import { useEffect, useState } from 'react';
import { AiLoadingScreen } from '@/components/ui/ai-loading-screen';
import { ADMIN_OPS_LIVE_PATH } from '@/lib/admin-ops-live';
import { ChevronDown, LayoutDashboard, Users, LogOut, Shield, UserPlus, BarChart3, Wallet, Box, Network, Bot, Cpu, Menu, X, KeyRound, Activity, FileText, Zap, Sparkles, Clock } from '@/components/ui/icons';

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard };

/** Menú agrupado por secciones (antes: 20 ítems sueltos, unos en cajas naranjas y otros no). */
export const ADMIN_NAV_SECTIONS: Array<{ id: string; title: string; items: NavItem[] }> = [
  {
    id: 'negocio',
    title: 'Negocio',
    items: [
      { href: '/admin', label: 'Resumen', icon: LayoutDashboard },
      { href: '/admin/leads', label: 'Leads', icon: UserPlus },
      { href: '/admin/finance', label: 'Finanzas clientes', icon: Wallet },
      { href: '/admin/facturas', label: 'Facturas manuales', icon: FileText },
      { href: '/admin/user-margins', label: 'Margen por usuario', icon: Wallet },
    ],
  },
  {
    id: 'clientes',
    title: 'Clientes',
    items: [
      { href: '/admin/users', label: 'Usuarios', icon: Users },
      { href: '/admin/registration-codes', label: 'Códigos de acceso', icon: KeyRound },
      { href: '/admin/promote', label: 'Promover admin', icon: Shield },
    ],
  },
  {
    id: 'ia',
    title: 'IA',
    items: [
      { href: '/admin/ai-config', label: 'Asistente AI', icon: Bot },
      { href: '/admin/landing-assist', label: 'Math / Math-ais', icon: Bot },
      { href: '/admin/model-stats', label: 'Modelos', icon: Cpu },
      { href: '/admin/inference-metrics', label: 'Tokens y costo LLM', icon: Zap },
      { href: '/admin/skills', label: 'Skills globales', icon: Sparkles },
      { href: '/admin/sub-agents', label: 'Sub-agentes', icon: Network },
      { href: '/admin/embeddings-3d', label: 'Embeddings 3D', icon: Box },
    ],
  },
  {
    id: 'operacion',
    title: 'Operación',
    items: [
      { href: ADMIN_OPS_LIVE_PATH, label: 'Observabilidad live', icon: Activity },
      { href: '/admin/widget-latency', label: 'Latencia widget', icon: Clock },
      { href: '/admin/widget-analytics', label: 'Widgets / uso', icon: BarChart3 },
      { href: '/admin/security-log', label: 'Log de seguridad', icon: Shield },
    ],
  },
];

const COLLAPSED_KEY = 'afhub_admin_nav_collapsed';

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== '/admin' && pathname.startsWith(href + '/'));
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const showSplash = useAuthSplashLoading(loading);
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLLAPSED_KEY);
      if (raw) setCollapsed(JSON.parse(raw) as Record<string, boolean>);
    } catch { /* sin storage */ }
  }, []);

  useEffect(() => {
    if (showSplash) return;
    if (!user) { router.push('/login'); return; }
    if (user.role !== 'admin') { router.push('/dashboard'); return; }
  }, [user, showSplash, router]);

  if (showSplash || !user) {
    return <AiLoadingScreen />;
  }

  if (user.role !== 'admin') return null;

  const toggleSection = (id: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* sin storage */ }
      return next;
    });
  };

  const navLinks = (
    <>
      {ADMIN_NAV_SECTIONS.map((section) => {
        const hasActive = section.items.some((i) => isActive(pathname, i.href));
        const open = hasActive || !collapsed[section.id];
        return (
          <div key={section.id} className="admin-nav__section">
            <button
              type="button"
              className="admin-nav__title"
              onClick={() => toggleSection(section.id)}
              aria-expanded={open}
            >
              <span>{section.title}</span>
              <ChevronDown size={14} style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
            </button>
            {open && section.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`admin-nav__link${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </Link>
              );
            })}
          </div>
        );
      })}
      <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="admin-nav__link admin-nav__back">
        ← Mi dashboard
      </Link>
    </>
  );

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--background)' }}>
      <aside style={{
        width: '228px', flexShrink: 0, background: 'var(--card)',
        borderRight: '1px solid var(--border)', flexDirection: 'column',
        padding: '20px 12px 14px', position: 'sticky', top: 0, height: '100vh',
        overflow: 'hidden',
      }} className="hidden md:flex">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 8px', marginBottom: '24px', flexShrink: 0 }}>
          <Shield size={16} style={{ color: '#6366f1' }} />
          <span style={{ fontSize: '16px', fontWeight: 800, color: '#6366f1' }}>Admin</span>
        </div>

        {/* El menú hace scroll propio: el pie (correo + Salir) ya no se monta encima de los últimos ítems. */}
        <nav className="admin-nav" style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginRight: '-6px', paddingRight: '6px' }}>
          {navLinks}
        </nav>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', marginTop: '8px', flexShrink: 0 }}>
          <p style={{ fontSize: '11px', color: 'var(--muted-foreground)', marginBottom: '8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {user.email}
          </p>
          <button
            onClick={async () => { await logout(); router.push('/'); }}
            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-foreground)', fontSize: '12px', cursor: 'pointer', width: '100%' }}
          >
            <LogOut size={13} /> Salir
          </button>
        </div>
      </aside>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header className="flex md:hidden" style={{
          alignItems: 'center', justifyContent: 'space-between',
          padding: '0 16px', height: '56px', background: 'var(--card)',
          borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, zIndex: 40,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={16} style={{ color: '#6366f1' }} />
            <span style={{ fontSize: '15px', fontWeight: 800, color: '#6366f1' }}>Admin</span>
          </div>
          <button
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 36, height: 36, borderRadius: '10px', cursor: 'pointer',
              border: '1px solid var(--border)',
              background: mobileOpen ? 'rgba(99,102,241,0.1)' : 'transparent',
              color: mobileOpen ? '#6366f1' : 'var(--foreground)',
            }}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </header>

        {mobileOpen && (
          <div
            className="md:hidden"
            onClick={() => setMobileOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 38, background: 'rgba(0,0,0,0.4)' }}
            aria-hidden
          />
        )}

        <div
          className="md:hidden"
          style={{
            position: 'fixed',
            top: 56,
            left: 0,
            bottom: 0,
            zIndex: 39,
            width: 240,
            background: 'var(--card)',
            borderRight: '1px solid var(--border)',
            transform: mobileOpen ? 'translateX(0)' : 'translateX(-100%)',
            transition: 'transform 0.25s ease',
            overflowY: 'auto',
          }}
        >
          <nav className="admin-nav" style={{ padding: '12px' }}>
            {navLinks}
          </nav>
          <div style={{ padding: '12px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <p style={{ fontSize: '11px', color: 'var(--muted-foreground)', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user.email}
            </p>
            <button
              type="button"
              onClick={async () => { await logout(); router.push('/'); }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted-foreground)', fontSize: '12px', cursor: 'pointer', flexShrink: 0 }}
            >
              <LogOut size={13} /> Salir
            </button>
          </div>
        </div>

        <main style={{ flex: 1, minWidth: 0, overflowY: 'auto' }} className="admin-main md:pt-0">
          {children}
        </main>
        <style>{ADMIN_SHELL_CSS}</style>
      </div>
    </div>
  );
}

/**
 * Estilos del shell. `.admin-main > *` es la raíz de cada página: antes cada una traía su propio
 * ancho y relleno (440, 880, 1100, 1200, sin tope…) y el admin se veía descuadrado entre páginas.
 */
const ADMIN_SHELL_CSS = `
.admin-nav { display: flex; flex-direction: column; gap: 14px; }
.admin-nav__section { display: flex; flex-direction: column; gap: 2px; }
.admin-nav__title {
  display: flex; align-items: center; justify-content: space-between; width: 100%;
  padding: 4px 10px; margin-bottom: 2px; border: 0; background: transparent; cursor: pointer;
  font-size: 10.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
  color: var(--muted-foreground);
}
.admin-nav__title:hover { color: var(--foreground); }
.admin-nav__link {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px;
  text-decoration: none; font-size: 13px; font-weight: 500; color: var(--foreground);
  border: 1px solid transparent; transition: background .12s, color .12s;
}
.admin-nav__link span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.admin-nav__link:hover { background: color-mix(in srgb, var(--foreground) 6%, transparent); }
.admin-nav__link.is-active { background: rgba(99,102,241,.12); color: #6366f1; font-weight: 650; }
.admin-nav__back { color: var(--muted-foreground); margin-top: 2px; }
.admin-main > * {
  width: 100%; max-width: 1240px !important; box-sizing: border-box;
  margin-left: auto !important; margin-right: auto !important;
  padding: 28px 32px 56px !important;
}
.admin-main h1 { font-size: 22px !important; font-weight: 750 !important; letter-spacing: -.015em; line-height: 1.25; }
@media (max-width: 767px) {
  .admin-main > * { padding: 18px 14px 40px !important; }
  .admin-main h1 { font-size: 19px !important; }
}
`;
