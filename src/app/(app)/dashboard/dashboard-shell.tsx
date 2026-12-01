'use client';

import { usePathname, useRouter } from 'next/navigation';
import { PANEL_TIMEZONE } from '@/lib/panel-dates';
import { useAuth } from '@/hooks/use-auth';
import { useAuthSplashLoading } from '@/hooks/use-auth-splash-loading';
import { SubscriptionProvider, useSubscription } from '@/hooks/use-subscription';
import { QueryProvider } from '@/providers/query-provider';
import { AiLoadingScreen } from '@/components/ui/ai-loading-screen';
import { SIDEBAR_COLLAPSED_PX } from '@/components/dashboard/dashboard-sidebar';
import { DashboardRail } from '@/components/dashboard/dashboard-rail';
import { DashboardMobileNav } from '@/components/dashboard/dashboard-mobile-nav';
import { TourProvider, useTour } from '@/components/onboarding/app-tour';
// import { initPaddleClient } from '@/lib/paddle-client'; // Paddle — comentado
import { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  Route,
  RotateCcw,
} from '@/components/ui/icons';
import { planIconFor } from '@/components/billing/plan-icon';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { LandingAccessGate } from '@/components/auth/landing-access-gate';
import { ThemeProvider } from '@mui/material/styles';
import { dashboardMuiTheme, dashboardMuiThemeDark } from '@/theme/dashboard-mui-theme';
import { DashboardThemeProvider, useDashboardTheme } from '@/hooks/use-dashboard-theme';

import { CHECKOUT_UPGRADE_PLAN_IDS, PLAN_DISPLAY, effectiveProductPlan, isApiOnlyDashboardPath, isApiOnlyPlan } from '@/lib/plan-catalog';
import { buildTrialExpiredWhatsAppUrl, buildWhatsAppMessageUrl, SALES_WHATSAPP_DISPLAY } from '@/lib/sales-whatsapp';

const SIDEBAR_COLLAPSED_KEY = 'dashboard-sidebar-collapsed';


/** Vistas de configuración (área Cuenta): fondo con el brillo de marca, en el tema que toque. */
export const CONFIG_ROUTE_RE = /^\/dashboard\/(settings|facturas|api|compliance)(\/|$)/;

/** Tema MUI según el tema del panel (claro / oscuro / sistema): igual en todas las vistas. */
function DashboardMuiTheme({ children }: { children: React.ReactNode }) {
  const { resolved } = useDashboardTheme();
  return <ThemeProvider theme={resolved === 'dark' ? dashboardMuiThemeDark : dashboardMuiTheme}>{children}</ThemeProvider>;
}

function SubscriptionExpiryGate() {
  const { user, logout } = useAuth();
  const { loading, hasAccess, isTrialActive, authExpired, subscription, lifecycle } = useSubscription();

  const blocked = useMemo(
    () => Boolean(user) && !authExpired && !loading && !hasAccess && !isTrialActive,
    [user, authExpired, loading, hasAccess, isTrialActive],
  );
  if (!blocked || authExpired) return null;

  const cerrarSesion = () => void logout().then(() => { window.location.href = '/login'; });
  const plan = subscription?.plan ?? '';

  // Qué se muestra depende de cuánto lleva sin acceso (ver account-lifecycle):
  // el primer mes es un aviso sobrio, después aparecen los precios, y pasados
  // los tres meses se avisa que los datos se van a eliminar.
  if (lifecycle?.stage === 'suspended_recent') {
    return <QuietSuspendedGate plan={plan} onLogout={cerrarSesion} />;
  }
  if (lifecycle?.stage === 'pending_deletion' || lifecycle?.stage === 'due_for_deletion') {
    return <DeletionWarningGate plan={plan} deletionAtSec={lifecycle.deletionAtSec} onLogout={cerrarSesion} />;
  }
  return <PricingGate subscription={subscription} onLogout={cerrarSesion} />;
}

/**
 * Primer mes sin acceso: el panel se apaga en gris con el símbolo del plan que
 * tenía. Sin precios ni presión — ya recibió el correo de suspensión.
 */
function QuietSuspendedGate({ plan, onLogout }: { plan: string; onLogout: () => void }) {
  const PlanIcon = planIconFor(plan);
  const planLabel = PLAN_DISPLAY[plan as keyof typeof PLAN_DISPLAY]?.label ?? plan;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="suspended-quiet-title"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // El panel de atrás se ve, pero apagado y fuera de uso.
        backdropFilter: 'grayscale(1) blur(1px)',
        background: 'rgba(248, 250, 252, 0.55)',
      }}
    >
      <Paper elevation={4} sx={{ p: 4, textAlign: 'center', maxWidth: 360, filter: 'grayscale(1)' }}>
        <PlanIcon size={40} style={{ opacity: 0.55 }} />
        <Typography id="suspended-quiet-title" variant="h6" sx={{ mt: 1.5 }}>
          Plan {planLabel}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
          Tu plan está inactivo.
        </Typography>
        <Button type="button" variant="outlined" color="inherit" size="small" onClick={onLogout}>
          Cerrar sesión
        </Button>
      </Paper>
    </div>
  );
}

/** Pasados los tres meses: se avisa que los datos se van a eliminar, con fecha. */
function DeletionWarningGate({
  plan, deletionAtSec, onLogout,
}: { plan: string; deletionAtSec: number; onLogout: () => void }) {
  const fecha = deletionAtSec
    ? new Date(deletionAtSec * 1000).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: PANEL_TIMEZONE })
    : null;
  const dias = deletionAtSec
    ? Math.max(0, Math.ceil((deletionAtSec * 1000 - Date.now()) / 86400000))
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="deletion-warning-title"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        backdropFilter: 'blur(6px)', background: 'rgba(15, 23, 42, 0.35)',
      }}
    >
      <Paper elevation={8} sx={{ p: 3, maxWidth: 520 }}>
        <Typography variant="overline" sx={{ color: 'error.main' }}>
          Cuenta suspendida
        </Typography>
        <Typography id="deletion-warning-title" variant="h5" sx={{ mt: 1, mb: 1.5 }}>
          Tus datos se van a eliminar
        </Typography>

        <Typography color="text.secondary" sx={{ mb: 2 }}>
          {fecha
            ? <>Vamos a eliminar de forma permanente tus agentes, widgets y conversaciones el <strong>{fecha}</strong>{dias != null ? ` (en ${dias} ${dias === 1 ? 'día' : 'días'})` : ''}.</>
            : <>Vamos a eliminar de forma permanente tus agentes, widgets y conversaciones próximamente.</>}
          {' '}Si reactivás tu plan antes de esa fecha no se pierde nada.
        </Typography>

        <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mb: 1.5 }}>
          {CHECKOUT_UPGRADE_PLAN_IDS.map((planId) => {
            const p = PLAN_DISPLAY[planId];
            return (
              <Button
                key={planId}
                component="a"
                href={buildTrialExpiredWhatsAppUrl(p.label, p.priceLabel)}
                target="_blank"
                rel="noopener noreferrer"
                variant={planId === plan ? 'contained' : 'outlined'}
                size="small"
              >
                {p.label} · {p.priceLabel}
              </Button>
            );
          })}
        </Stack>

        <Button type="button" variant="outlined" color="inherit" onClick={onLogout}>
          Cerrar sesión
        </Button>
      </Paper>
    </div>
  );
}

/** Entre el mes y los tres meses: el modal de precios de siempre. */
function PricingGate({
  subscription, onLogout,
}: { subscription: { trialEndsAt?: string | null } | null; onLogout: () => void }) {
  const expiredAt = subscription?.trialEndsAt
    ? new Date(subscription.trialEndsAt).toLocaleDateString('es', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: PANEL_TIMEZONE,
    })
    : null;

  // Bloqueo permanente — no se puede cerrar. Solo suscribirse o cerrar sesión.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-expired-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(2,6,23,0.72)',
        backdropFilter: 'blur(6px)',
      }}
    >
      <Paper
        elevation={8}
        sx={{
          width: 'min(560px, 100%)',
          borderRadius: 3,
          p: 3,
          bgcolor: 'background.paper',
        }}
      >
        <Typography variant="overline" color="text.secondary">
          Suscripción inactiva
        </Typography>
        <Typography id="trial-expired-title" variant="h5" sx={{ mt: 1, mb: 1.5 }}>
          Tu plan de pago no está activo
        </Typography>

        <Typography color="text.secondary" sx={{ mb: 2.5 }}>
          {expiredAt
            ? `Tu suscripción terminó el ${expiredAt}.`
            : 'Necesitas una suscripción activa para usar el dashboard.'}{' '}
          Elige un plan y contáctanos por WhatsApp para activarlo, o cierra sesión.
        </Typography>

        <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mb: 1.5 }}>
          {CHECKOUT_UPGRADE_PLAN_IDS.map((planId) => {
            const plan = PLAN_DISPLAY[planId];
            return (
              <Button
                key={planId}
                component="a"
                href={buildTrialExpiredWhatsAppUrl(plan.label, plan.priceLabel)}
                target="_blank"
                rel="noopener noreferrer"
                variant="contained"
                size="small"
              >
                {plan.label} · {plan.priceLabel}
              </Button>
            );
          })}
        </Stack>

        <Button
          component="a"
          href={buildWhatsAppMessageUrl('Hola, mi suscripción de BotIvA no está activa y quiero hablar con un asesor.')}
          target="_blank"
          rel="noopener noreferrer"
          variant="contained"
          color="success"
          fullWidth
          sx={{ mb: 0.75 }}
        >
          💬 Hablar con un asesor por WhatsApp
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, textAlign: 'center' }}>
          WhatsApp: {SALES_WHATSAPP_DISPLAY}
        </Typography>

        <Button
          type="button"
          variant="outlined"
          color="inherit"
          onClick={onLogout}
        >
          Cerrar sesión
        </Button>
      </Paper>
    </div>
  );
}

function SidebarExpiryBadge() {
  const { loading, hasAccess, isTrialActive } = useSubscription();
  if (loading || hasAccess || isTrialActive) return null;
  return (
    <div style={{
      marginBottom: '12px',
      padding: '10px 12px',
      borderRadius: '12px',
      border: 'none',
      background: 'var(--muted)',
      boxShadow: 'var(--shadow-surface-sm)',
    }}>
      <p style={{ margin: 0, fontSize: '11px', fontWeight: 600, color: 'var(--foreground)', marginBottom: '8px' }}>
        Suscripción inactiva
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {CHECKOUT_UPGRADE_PLAN_IDS.map((planId) => {
          const plan = PLAN_DISPLAY[planId];
          return (
          <a
            key={planId}
            href={buildTrialExpiredWhatsAppUrl(plan.label, plan.priceLabel)}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              border: 0,
              borderRadius: '8px',
              padding: '6px 10px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#fff',
              cursor: 'pointer',
              background: 'var(--brand-primary)',
              textDecoration: 'none',
              textAlign: 'center',
            }}
          >
            {plan.label} · {plan.priceLabel}
          </a>
        );})}
      </div>
    </div>
  );
}

function JourneyProgress() {
  const { journeyPercent, journeyComplete, completedCount, totalStages, currentStageLabel } = useTour();

  /** Con el camino al 100% no mostramos la tarjeta de progreso (evita que el "100%" quede fijo en el sidebar). */
  if (journeyComplete) return null;

  return (
    <div
      className="card-texture"
      style={{
        marginBottom: '14px',
        padding: '12px 12px 14px',
        borderRadius: '12px',
        border: 'none',
        background: 'linear-gradient(145deg, var(--card), color-mix(in srgb, var(--muted) 60%, var(--card)))',
        boxShadow: 'var(--shadow-surface-sm)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
        <span style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>
          Camino trial
        </span>
        <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--foreground)' }}>{journeyPercent}%</span>
      </div>
      <div
        style={{
          height: '6px',
          borderRadius: '999px',
          background: 'var(--muted)',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${journeyPercent}%`,
            borderRadius: '999px',
            background: 'var(--brand-primary)',
            transition: 'width 0.45s ease',
            boxShadow: '0 0 12px rgba(var(--brand-primary-rgb),0.25)',
          }}
        />
      </div>
      <p style={{ fontSize: '10px', color: 'var(--muted-foreground)', margin: '8px 0 0', lineHeight: 1.45 }}>
        {`Etapa actual: ${currentStageLabel ?? '…'} · ${completedCount}/${totalStages} etapas`}
      </p>
    </div>
  );
}

function TourActions() {
  const { startTour, resetJourney, journeyComplete } = useTour();

  return (
    <div style={{ display: 'grid', gap: '8px', marginBottom: '12px' }}>
      {!journeyComplete && (
      <button
        type="button"
        onClick={() => startTour()}
        className="dashboard-sidebar-tour-btn dashboard-sidebar-tour-btn--primary"
      >
        <Route size={14} />
        Iniciar guía
      </button>
      )}
      <button
        type="button"
        onClick={() => {
          resetJourney();
          startTour();
        }}
        className="dashboard-sidebar-tour-btn dashboard-sidebar-tour-btn--ghost"
      >
        <RotateCcw size={14} />
        Reiniciar guía
      </button>
    </div>
  );
}

function ApiOnlyDashboardGate({
  pathname,
  children,
}: {
  pathname: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { subscription, loading } = useSubscription();
  const plan = effectiveProductPlan(subscription?.plan ?? 'free', subscription?.status ?? 'free');
  const apiOnly = isApiOnlyPlan(plan);

  useEffect(() => {
    if (loading || !apiOnly) return;
    if (!isApiOnlyDashboardPath(pathname)) {
      router.replace('/dashboard/api');
    }
  }, [loading, apiOnly, pathname, router]);

  if (!loading && apiOnly && !isApiOnlyDashboardPath(pathname)) {
    return null;
  }

  return <>{children}</>;
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, stopImpersonating, landingAccessLockRequired, clearLandingAccessLock, refreshUser } = useAuth();
  const showSplash = useAuthSplashLoading(loading);
  const router = useRouter();
  const pathname = usePathname();
  const isFlowEditorRoute = /^\/dashboard\/flows\/[^/]+\/edit$/.test(pathname);
  /** Vistas de configuración (área Cuenta): siempre oscuras, con el fondo de los estudios. */
  const isConfigRoute = CONFIG_ROUTE_RE.test(pathname);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);

  // Siempre cerrada al montar / recargar. El usuario puede abrirla en la sesión;
  // no restauramos el estado expandido desde localStorage.
  useEffect(() => {
    setSidebarCollapsed(true);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, '1');
    } catch {
      /* noop */
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        /* noop */
      }
      return next;
    });
  };

  useEffect(() => {
    if (!showSplash && !user) router.push('/login');
  }, [user, showSplash, router]);

  if (showSplash) {
    return <AiLoadingScreen />;
  }

  if (!user) return null;

  if (landingAccessLockRequired) {
    return (
      <LandingAccessGate
        mode="session"
        onVerified={async () => {
          clearLandingAccessLock();
          await refreshUser();
        }}
      />
    );
  }

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  return (
    <QueryProvider>
    <SubscriptionProvider>
      <TourProvider>
      <DashboardThemeProvider>
      <DashboardMuiTheme>
      <SubscriptionExpiryGate />
      <div
        className="dashboard-root-texture"
        style={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: '100vh',
          height: '100vh',
          maxHeight: '100vh',
          overflow: 'hidden',
          background: 'var(--background)',
        }}
      >
        {user.impersonation && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              padding: '10px 16px',
              background: 'linear-gradient(90deg, rgba(234,179,8,0.18), rgba(220,38,38,0.12))',
              borderBottom: '1px solid rgba(234,179,8,0.35)',
              fontSize: '13px',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, color: 'var(--foreground)' }}>
              <ShieldAlert size={16} style={{ color: '#ca8a04', flexShrink: 0 }} />
              Modo suplantación: actuando como <strong>{user.email}</strong>
              <span style={{ color: 'var(--muted-foreground)', fontWeight: 500 }}>
                (admin: {user.impersonation.adminEmail})
              </span>
            </span>
            <button
              type="button"
              onClick={async () => {
                const r = await stopImpersonating();
                if (r.ok) router.push('/admin');
              }}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(202,138,4,0.5)',
                background: 'var(--background)',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
                color: 'var(--foreground)',
              }}
            >
              Volver a administración
            </button>
          </div>
        )}
        <div style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
        {!isFlowEditorRoute && (
        <DashboardRail
          pathname={pathname}
          user={user}
          pinned={!sidebarCollapsed}
          onTogglePin={toggleSidebar}
          onLogout={() => void handleLogout()}
          footer={
            <>
              <SidebarExpiryBadge />
              <JourneyProgress />
              <TourActions />
            </>
          }
        />
        )}

        {/* Main content */}
        <main
          className={isFlowEditorRoute ? 'dashboard-main dashboard-main--flow-editor' : `dashboard-main${isConfigRoute ? ' dashboard-main--config' : ''}`}
        >
          <ApiOnlyDashboardGate pathname={pathname}>
            {children}
          </ApiOnlyDashboardGate>
        </main>

        {!isFlowEditorRoute && (
        <DashboardMobileNav
          pathname={pathname}
          user={user}
          onLogout={() => void handleLogout()}
          menuFooter={
            <>
              <SidebarExpiryBadge />
              <JourneyProgress />
              <TourActions />
            </>
          }
        />
        )}
        </div>
      </div>
      </DashboardMuiTheme>
      </DashboardThemeProvider>
      </TourProvider>
    </SubscriptionProvider>
    </QueryProvider>
  );
}
