# platform.quinini — `agent-flow-landing`

Landing pública + **dashboard** de BotIvA (agentes, widgets, inbox, chats, facturación).
Next.js 15 (App Router). Sirve el **SDK embebible** del widget y hace de **proxy de chat**
hacia AgentFlowhub. Parte del ecosistema — ver `../CLAUDE.md` y `../docs/ARCHITECTURE-UML.md`.

## Arranque

```bash
npm run dev            # next dev -p 3201  → http://127.0.0.1:3201
npm run typecheck      # tsc --noEmit  → limpio, bloqueante en CI
npm run test           # vitest run  → 695 tests, deben seguir en verde
npm run build          # build:widget + next build
```

Stack local completo (con AIBackHub + API REST): `../scripts/botiva-local-up.sh`.

## Cosas que NO son obvias

- **`npm run typecheck` está limpio y es bloqueante en CI** (los 8 errores que había
  en `src/lib/__tests__/` se arreglaron). Si lo rompés, no mergea.
- **Runtime: Node 24** (`.nvmrc`, `engines`, `Dockerfile`, CI). Node 20 quedó EOL el
  2026-04-30. Antes de tocar versiones leé `../docs/RUNTIME-UPGRADES.md`.
- **Deploy: SOLO GCP / Cloud Run (Vercel DESACTIVADO desde 2026-11).** Ya no hay deploy a Vercel.
  Dos servicios Cloud Run desde el mismo código (`us-east4` desde 2026-12-10): **`platform-landing`** (botiva.space,
  solo landing + `/crear`; flag env `LANDING_ONLY=1` redirige /dashboard y /admin a `app.botiva.space`)
  y **`platform-quinini`** (app.botiva.space, dashboard + admin + todo). Secretos en Secret Manager como
  `platform-quinini-<nombre>`. Deploy manual: `gcloud run deploy <svc> --source . --region=us-east4`
  (platform-quinini preserva su config sin env-file; la landing usa `env-landing.yaml` con `LANDING_ONLY`
  + `APP_PUBLIC_URL`). `botiva.space`/`app.botiva.space` ya apuntan a Cloud Run (DNS en Cloudflare, gris).
- **Widget SDK**: se edita en **`scripts/widget/core.js`** (+ `flow-mode.js`) y se compila
  a `public/widget.js` con `npm run build:widget`. **Nunca** edites `public/widget.js`,
  `public/assist.js` ni `public/sdk/**` a mano — están minificados y se regeneran.
- **Mongo**: modelos en `src/lib/db/models.ts` (colección `agentflowhub_landing`, la misma
  que usan AgentFlowhub, API-REST y cron). `connectDB()` desde `src/lib/db/connection.ts`.
- **En prod Mongoose no crea índices ni colecciones** (`autoIndex`/`autoCreate` apagados en
  Vercel y Cloud Run: encolaban 138 órdenes delante del chat en cada arranque en frío, ~8 s).
  **Índice nuevo en un schema → `npm run db:indexes`** (`-- --check` para solo mirar).
  `npm run bench:db-cold` mide frío vs caliente; si vuelve a alertar, algo se encola al arrancar.
- **Auth de dashboard**: cookie `afhub_session` → `verifySessionToken(token)` de `src/lib/auth.ts`.
  Auth de widgets: token `wt_…` en el campo `afhubToken` del `Widget`.
- **Chat del widget**: `/api/widget/chat` reenvía a AgentFlowhub (`AGENTFLOWHUB_URL`),
  que a su vez reenvía a matias-backend (`BACKEND_URL`). Eventos de telemetría van a
  `/api/widget/events` y de ahí a AIBackHub `/api/widget-events`.
- **Persistencia de transcript**: `respondAndPersist` / `persistWidgetTranscript`
  (`src/lib/widget-transcript.ts`) escriben `WidgetMessage` con `after()` — fire-and-forget
  pero garantizado en serverless.
- En AWS Lambda no se puede crear `./data` bajo `/var/task` → usar
  `ensureWritableDataDir()` de `src/lib/server-writable-data-dir`.

## Identidad firmada del cliente final (widget)

- El widget envía `identity: { claims, ts, sig }` (firmada por el servidor de la empresa, HMAC v1,
  12 h). La ruta `/api/widget/chat` **siempre** borra `verifiedIdentity`/`identity` del cuerpo y solo
  re-inyecta `verifiedIdentity` si `verifyWidgetIdentity` valida con `Widget.identitySecret`
  (`select: false`: pedirlo con `.select('+identitySecret')`). Lógica en `src/lib/widget-identity.ts`;
  el test con vector de PHP real no se toca sin regenerarlo en PHP.
- `widget-chat-direct-mcp.ts` reenvía `verifiedIdentity` al hub; el MCP MySQL la usa como filtro.
- Guía: `API-REST-AGENT-FLOW/docs/IDENTIDAD-WIDGET-Y-MYSQL.md`

## Convenciones

- `src/lib/dashboard-fetch.ts` + `src/lib/dashboard-query-keys.ts` + `src/stores/dashboard-ui-store.ts`
  concentran fetchers, claves de TanStack Query y estado de UI del dashboard.
- Estilos: Tailwind + clases BEM en `src/app/globals.css` (ej. `chats-page__*`).
- Tests junto al código (`*.test.ts`) o en `src/lib/__tests__/`. BDD en `features/` + `cucumber.mjs`.
- `next lint` no tiene ESLint configurado (pide setup interactivo) — usar `typecheck` + `test`.

## Reglas de trabajo (esta ronda)

- **Solo local. Sin `git push`, sin deploy** salvo OK explícito por acción.
- No romper los 695 tests. No modificar tests existentes.
