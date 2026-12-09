/**
 * GET /api/admin/embedding-viz — proxy seguro hacia AIBackHub (PCA 3D en el hub).
 * Solo sesión admin de la landing; claves solo en servidor.
 */

import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connection';
import { User, ClientAgent } from '@/lib/db/models';
import { verifySessionToken } from '@/lib/auth';
import { getAibackhubBaseUrl, hubCreateHeaders } from '@/lib/aibackhub-sync';

async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('afhub_session')?.value;
  if (!token) return null;
  const userId = verifySessionToken(token);
  if (!userId) return null;
  await connectDB();
  const user = await User.findById(userId).lean() as { role?: string } | null;
  if (!user || user.role !== 'admin') return null;
  return userId;
}

export async function GET(req: NextRequest) {
  const adminId = await requireAdmin(req);
  if (!adminId) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });

  const base = getAibackhubBaseUrl();
  if (!base) {
    return NextResponse.json(
      { ok: false, error: 'BACKEND_URL no configurada; no se puede consultar AIBackHub.' },
      { status: 503 },
    );
  }

  const sp = req.nextUrl.searchParams;
  // ?users=1 → usuarios con agentes (para el filtro por usuario).
  if (sp.get('users') === '1') return NextResponse.json({ ok: true, users: await usersWithAgents() });
  // ?entryId= → detalle de un fragmento (texto completo + origen).
  const entryId = sp.get('entryId')?.trim();
  if (entryId) {
    return forward(`${base}/api/admin/embedding-viz/entry/${encodeURIComponent(entryId)}`, hubHeaders(sp));
  }
  const url = new URL(`${base}/api/admin/embedding-viz/points`);
  const limit = sp.get('limit');
  if (limit) url.searchParams.set('limit', limit);
  const agentId = sp.get('agentId');
  if (agentId) url.searchParams.set('agentId', agentId);
  const userId = sp.get('userId')?.trim();
  if (userId && !agentId) {
    const ids = await hubAgentIdsForUser(userId);
    if (!ids.length) return NextResponse.json({ ok: true, dim: 0, count: 0, points: [], edges: [], message: 'Este usuario no tiene agentes con conocimiento.' });
    url.searchParams.set('agentIds', ids.join(','));
  }
  const type = sp.get('type');
  if (type) url.searchParams.set('type', type);
  const types = sp.get('types');
  if (types) url.searchParams.set('types', types);

  if (sp.get('edges') === '0') url.searchParams.set('edges', '0');
  return forward(url.toString(), hubHeaders(sp));
}

/** POST /api/admin/embedding-viz { q, agentId?, type? } — qué recuperaría el agente para esa pregunta. */
export async function POST(req: NextRequest) {
  const adminId = await requireAdmin(req);
  if (!adminId) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const base = getAibackhubBaseUrl();
  if (!base) return NextResponse.json({ ok: false, error: 'BACKEND_URL no configurada.' }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { q?: unknown; agentId?: unknown; type?: unknown; userId?: unknown } | null;
  const agentId = typeof body?.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : undefined;
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const agentIds = userId && !agentId ? await hubAgentIdsForUser(userId) : undefined;
  if (agentIds && !agentIds.length) return NextResponse.json({ ok: true, hits: [] });
  const payload = {
    q: typeof body?.q === 'string' ? body.q.slice(0, 1000) : '',
    agentId,
    agentIds,
    type: typeof body?.type === 'string' ? body.type : undefined,
    types: typeof (body as { types?: unknown } | null)?.types === 'string' ? (body as { types: string }).types.split(',') : undefined,
  };
  // hubHeaders ya trae 'Content-Type'; otra en minúscula la duplicaba y Express no leía el cuerpo.
  const headers = hubHeaders(req.nextUrl.searchParams);
  return forward(`${base}/api/admin/embedding-viz/query`, headers, JSON.stringify(payload));
}

function hubHeaders(sp: URLSearchParams): Record<string, string> {
  const headers: Record<string, string> = { ...hubCreateHeaders() };
  const tenantOverride = sp.get('tenantId')?.trim();
  if (tenantOverride) headers['x-tenant-id'] = tenantOverride;
  const adminKey = process.env.AIBACKHUB_ADMIN_KEY?.trim();
  if (adminKey) headers['x-admin-key'] = adminKey;
  return headers;
}

async function forward(url: string, headers: Record<string, string>, body?: string) {
  try {
    const res = await fetch(url, body ? { method: 'POST', headers, body, cache: 'no-store' } : { headers, cache: 'no-store' });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = { ok: false, error: text.slice(0, 400) };
    }
    return NextResponse.json(data, { status: res.status });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Error al conectar con AIBackHub.' },
      { status: 502 },
    );
  }
}

/** IDs del hub (los que lleva cada embedding en `agentId`) de los agentes de un usuario. */
async function hubAgentIdsForUser(userId: string): Promise<string[]> {
  if (!/^[a-f0-9]{24}$/i.test(userId)) return [];
  await connectDB();
  const agents = (await ClientAgent.find({ userId, agentHubId: { $nin: [null, ''] } }).select('agentHubId').lean()) as Array<{ agentHubId?: string | null }>;
  return [...new Set(agents.map((a) => a.agentHubId).filter((x): x is string => !!x))];
}

/** Usuarios que tienen al menos un agente sincronizado con el hub, con sus agentes. */
async function usersWithAgents() {
  await connectDB();
  const agents = (await ClientAgent.find({ agentHubId: { $nin: [null, ''] } }).select('userId name agentHubId').lean()) as Array<{ userId: string; name: string; agentHubId: string }>;
  const byUser = new Map<string, { name: string; hubId: string }[]>();
  for (const a of agents) {
    if (!byUser.has(a.userId)) byUser.set(a.userId, []);
    byUser.get(a.userId)!.push({ name: a.name, hubId: a.agentHubId });
  }
  const ids = [...byUser.keys()].filter((id) => /^[a-f0-9]{24}$/i.test(id));
  const users = (await User.find({ _id: { $in: ids } }).select('email displayName').lean()) as Array<{ _id: unknown; email: string; displayName?: string }>;
  return users
    .map((u) => ({ userId: String(u._id), email: u.email, name: u.displayName ?? '', agents: byUser.get(String(u._id)) ?? [] }))
    .sort((a, b) => a.email.localeCompare(b.email));
}
