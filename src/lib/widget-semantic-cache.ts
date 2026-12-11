/**
 * Cliente de la caché semántica del backend (camino de inferencia directa, agentes sin tools).
 * El backend decide si el agente la tiene activa y si el turno es elegible; aquí solo se
 * consulta y se guarda. Fail-open: cualquier error o demora → se llama al modelo como siempre.
 */
import { hubCreateHeaders, hubFetch } from '@/lib/aibackhub-sync';

export const SEMANTIC_LOOKUP_TIMEOUT_MS = 900;

export type SemanticTurn = {
  agentId: string;
  message: string;
  historyLength: number;
  hasVerifiedIdentity: boolean;
  hasSessionContext: boolean;
  sandbox: boolean;
};

/** Señales que la landing ve antes de llamar al modelo (puro, testeable). */
export function semanticTurnFromBody(agentHubId: string, parsed: Record<string, unknown>): SemanticTurn | null {
  const message = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  if (!agentHubId.trim() || !message) return null;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    agentId: agentHubId.trim(),
    message,
    historyLength: Array.isArray(parsed.history) ? parsed.history.length : 0,
    hasVerifiedIdentity: Boolean(parsed.verifiedIdentity),
    hasSessionContext: Boolean(
      str(parsed.sessionContextBlock) || str(parsed.pagePath) || parsed.screenContext || str(parsed.systemPromptOverride),
    ),
    sandbox: parsed.sandbox === true,
  };
}

export async function lookupSemanticReply(turn: SemanticTurn): Promise<string | null> {
  try {
    const res = await hubFetch(
      '/api/mcp/semantic-cache/lookup',
      { method: 'POST', headers: hubCreateHeaders(), body: JSON.stringify(turn) },
      SEMANTIC_LOOKUP_TIMEOUT_MS,
    );
    const j = (await res.json().catch(() => ({}))) as { data?: { hit?: boolean; answer?: string } };
    return res.ok && j.data?.hit && typeof j.data.answer === 'string' && j.data.answer.trim() ? j.data.answer : null;
  } catch {
    return null;
  }
}

export async function storeSemanticReply(turn: SemanticTurn, answer: string): Promise<void> {
  try {
    await hubFetch(
      '/api/mcp/semantic-cache/store',
      { method: 'POST', headers: hubCreateHeaders(), body: JSON.stringify({ ...turn, answer }) },
      5_000,
    );
  } catch {
    /* fire-and-forget */
  }
}
