/**
 * Cuando el agente tiene webhook builtin configurado, el proxy por defecto va a
 * AgentFlowhub → a veces solo `/api/models` sin tools: el modelo “simula” JSON.
 * Si llamamos a AIBackHub `POST /api/mcp/widget-chat`, sí se ejecuta el POST real.
 */

import { stripLeakedToolCalls } from '@/lib/widget-reply-tool-leak';
import { currentViewBlock } from '@/lib/widget-page-nav';
import { appMapContextBlock, type AppMapEntry } from '@/lib/widget-app-map';
import { screenContextBlock } from '@/lib/widget-screen-context';
import { flowContextBlock } from '@/lib/flow-handoff';
import { connectDB } from '@/lib/db/connection';
import { ClientAgent } from '@/lib/db/models';
import {
  getAibackhubBaseUrl,
  hubCreateHeaders,
  syncHubCatalogFromLandingAgentDoc,
} from '@/lib/aibackhub-sync';
import { agentSkillsNeedMcpTools } from '@/lib/agent-skills-mcp';
import { logWidgetFlow, widgetInventoryReplyProbe, widgetMessageProbe, widgetToolsProbe } from '@/lib/debug-widget-flow';
import { agentHasAnyWebhook } from '@/lib/agent-webhooks';
import { agentHasAnySheet } from '@/lib/agent-sheets';
import { shouldOmitMcpPipelineForTurn } from '@/lib/widget-mcp-turn-gate';
import {
  buildUserPromptWithSessionContext,
  buildVisionSessionBlock,
  finalizeWidgetChatBodyWithVision,
  VISION_SYSTEM_INSTRUCTIONS,
} from '@/lib/widget-chat-vision-context';
import type { WidgetImageEnrichment } from '@/lib/widget-chat-images';

export function clientAgentHasWebhookUrl(agent: {
  tools?: Array<{ toolId?: string; config?: unknown }>;
} | null): boolean {
  return agentHasAnyWebhook(agent) || agentHasAnySheet(agent);
}

const HUBSPOT_WIDGET_AUTO_TOOL_IDS = [
  'mcp:hubspot:hubspot_search_contacts',
  'mcp:hubspot:hubspot_create_contact',
] as const;

function clientAgentWantsHubspotWidgetAutoCapture(ca: {
  hubspotAutoCaptureContacts?: boolean;
  enabledMcpToolIds?: string[];
}): boolean {
  if (ca.hubspotAutoCaptureContacts !== true) return false;
  const ids = ca.enabledMcpToolIds ?? [];
  return HUBSPOT_WIDGET_AUTO_TOOL_IDS.every((id) => ids.includes(id));
}

/** Tokens reales que reporta el motor (suma de todas las llamadas al modelo del turno). */
export type HubModelUsage = {
  model: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
};

export type DirectMcpWidgetChatResult = {
  reply: string;
  toolsUsed?: string[];
  toolRounds?: number;
  usage?: HubModelUsage;
};

/** Valida `usage` del motor; undefined si falta o viene malformado (motor viejo → se estima como antes). */
export function parseHubModelUsage(raw: unknown): HubModelUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
  const inputTokens = num(u.inputTokens);
  const outputTokens = num(u.outputTokens);
  if (inputTokens === null || outputTokens === null) return undefined;
  return {
    model: typeof u.model === 'string' ? u.model.slice(0, 120) : '',
    provider: typeof u.provider === 'string' ? u.provider.slice(0, 60) : '',
    inputTokens,
    outputTokens,
  };
}

/**
 * Intenta responder vía MCP del hub (ejecución real de webhook). Devuelve null si no aplica o falla.
 * `ownerUserId` limita el lookup al agente del widget (evita agentId arbitrario en el body).
 */
function sanitizeVerifiedIdentity(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Código con el que el hub rechaza un turno cuando el agente no tiene ninguna tool disponible. */
export const NO_MCP_TOOLS_CODE = 'NO_MCP_TOOLS';

export async function tryServeWidgetChatViaHubMcp(params: {
  widgetTokenStartsWithWt: boolean;
  parsedAgentId: string;
  rawBody: string;
  ownerUserId: string;
  /** Última defensa: fusionar OCR/visión justo antes del POST a AIBackHub. */
  visionEnrichment?: WidgetImageEnrichment | null;
  strictPurposeSuffix?: string;
  /** Si se pasa, usa SSE del hub y emite fases reales durante la ejecución. */
  onStatus?: (phase: string, message: string) => void;
  /** Streaming real: trozos de la respuesta según los escribe el modelo (requiere `onStatus`). */
  onToken?: (delta: string) => void;
  /** El texto ya emitido era provisional (el hub lo descartó): el widget debe borrarlo. */
  onTokenReset?: () => void;
  /** Claims ya verificados por `resolveVerifiedWidgetIdentity`. Nunca se leen del cuerpo. */
  verifiedIdentity?: Record<string, string>;
  /** Diagnóstico: estado de la identidad en este mensaje (sin valores); el hub lo registra. */
  identityStatus?: string;
  /** Diagnóstico: Origin de la petición del navegador (qué sitio embebe el widget). */
  clientOrigin?: string;
  /** Mapa de la app del widget (`getWidgetAppMap`); vacío = solo la línea de página actual. */
  appMap?: AppMapEntry[];
  /** "Leer la pantalla" activado en el widget (servidor): solo entonces se usa `screenContext` del cuerpo. */
  screenContextEnabled?: boolean;
  /**
   * Se marca `noMcpTools` si el hub rechazó el turno porque el agente no tiene ninguna tool
   * disponible (p. ej. su única integración está caída). El que llama puede seguir por la
   * inferencia directa sin perder la página actual ni la navegación.
   */
  outcome?: { noMcpTools?: boolean };
  /**
   * Banco de pruebas (scripts/eval): el hub responde igual pero simula las herramientas que
   * escriben (tickets, webhooks, contactos) y no captura leads. Nunca lo activa el widget.
   */
  sandbox?: boolean;
}): Promise<DirectMcpWidgetChatResult | null> {
  if (!params.widgetTokenStartsWithWt || !params.parsedAgentId.trim()) {
    logWidgetFlow('🚫', 'direct:skip', 'sin wt_ o agentId', { agentId: params.parsedAgentId });
    return null;
  }
  const hubBase = getAibackhubBaseUrl();
  if (!hubBase) {
    logWidgetFlow('🚫', 'direct:skip', 'BACKEND_URL / AIBackHub vacío');
    return null;
  }

  let rawBody = params.rawBody;
  if (params.visionEnrichment?.analyses?.length) {
    try {
      rawBody = await finalizeWidgetChatBodyWithVision({
        rawBody,
        enrichment: params.visionEnrichment,
        agentId: params.parsedAgentId,
        ownerUserId: params.ownerUserId,
        strictPurposeSuffix: params.strictPurposeSuffix,
        force: true,
      });
      logWidgetFlow('👁️', 'direct:vision', 'contexto OCR/visión aplicado antes de MCP', {
        agentId: params.parsedAgentId,
      });
    } catch (visionErr) {
      logWidgetFlow('⚠️', 'direct:visionErr', visionErr instanceof Error ? visionErr.message : String(visionErr));
    }
  }

  let parsed: {
    message?: string;
    history?: Array<{ role: string; content: string }>;
    agentId?: string;
    sessionId?: string;
    sessionContextBlock?: string;
    systemPromptOverride?: string;
    visitorEmail?: string;
    visitorName?: string;
    visitorUserId?: string;
    visitorId?: string;
    pagePath?: string;
    /** document.title de la página del cliente (identifica vistas fuera del mapa). */
    pageTitle?: string;
    /** Estructura de la pantalla del cliente (ver widget-screen-context). */
    screenContext?: unknown;
    /** Respuestas de un flujo que pasó al agente (nodo agent_handoff). */
    flowContext?: unknown;
  };
  try {
    parsed = JSON.parse(rawBody) as typeof parsed;
  } catch {
    return null;
  }

  const message = typeof parsed.message === 'string' ? parsed.message : '';
  if (!message.trim()) {
    logWidgetFlow('🚫', 'direct:skip', 'mensaje vacío');
    return null;
  }

  let sessionBlock =
    typeof parsed.sessionContextBlock === 'string' ? parsed.sessionContextBlock.trim() : '';
  if (
    params.visionEnrichment?.analyses?.length &&
    (!sessionBlock || !sessionBlock.includes('Contenido detectado'))
  ) {
    sessionBlock = sessionBlock
      ? `${buildVisionSessionBlock(params.visionEnrichment)}\n\n---\n\n${sessionBlock}`
      : buildVisionSessionBlock(params.visionEnrichment);
  }

  const promptForModel = buildUserPromptWithSessionContext(message.trim(), sessionBlock);

  await connectDB();
  const id = params.parsedAgentId.trim();
  logWidgetFlow('🧲', 'direct:start', 'POST /api/mcp/widget-chat en AIBackHub', {
    agentId: id,
    hubBase,
    ...widgetMessageProbe(message),
  });

  const orClause: Array<Record<string, unknown>> = [];
  if (/^[a-f0-9]{24}$/i.test(id)) {
    orClause.push({ _id: id });
  }
  orClause.push({ agentHubId: id });

  const ca = await ClientAgent.findOne({
    $and: [
      { $or: orClause },
      { $or: [{ userId: params.ownerUserId }, { isPlatform: true }] },
    ],
  }).lean();
  const skillsNeedMcp = Boolean(ca && agentSkillsNeedMcpTools(ca));
  const hasExplicitMcpIds = Array.isArray(ca?.enabledMcpToolIds)
    ? ca.enabledMcpToolIds.some(
        (t: unknown) => typeof t === 'string' && (t.startsWith('mcp:') || t.startsWith('std:')),
      )
    : false;
  const eligible =
    Boolean(ca) &&
    (clientAgentHasWebhookUrl(ca) ||
      clientAgentWantsHubspotWidgetAutoCapture(ca) ||
      skillsNeedMcp ||
      hasExplicitMcpIds);
  if (!ca || !eligible) {
    logWidgetFlow('🚫', 'direct:skip', 'agente sin webhook/HubSpot/skills-MCP/tools explícitas', {
      agentId: id,
      foundAgent: Boolean(ca),
      skillsNeedMcp,
      hasExplicitMcpIds,
    });
    return null;
  }

  // Saludos: no pagar pipeline MCP; HubSpot/webhook nunca se omiten.
  if (
    shouldOmitMcpPipelineForTurn({
      hasWebhook: clientAgentHasWebhookUrl(ca),
      wantsHubspotAutoCapture: clientAgentWantsHubspotWidgetAutoCapture(ca),
      skillsNeedMcp,
      hasExplicitMcpIds,
      message,
      history: Array.isArray(parsed.history) ? parsed.history : undefined,
    })
  ) {
    logWidgetFlow('⚡', 'direct:skip', 'mensaje trivial — omitir MCP (fast-path models)', {
      agentId: id,
    });
    return null;
  }

  // Modelos de imagen (hf/...stable-diffusion, hf/...flux, vx/...image, etc.) deben ir
  // por el proxy estándar de AgentFlowhub que tiene la lógica text-to-image.
  // Este endpoint MCP solo hace chat de texto (replyProvider: google-ai).
  const agentModel = typeof ca.model === 'string' ? ca.model.trim().toLowerCase() : '';
  const isImageModel =
    (agentModel.startsWith('hf/') && (agentModel.includes('stable-diffusion') || agentModel.includes('flux') || agentModel.includes('image-gen'))) ||
    (agentModel.startsWith('vx/') && (agentModel.includes('image') || agentModel.includes('nano-banana')));
  if (isImageModel) {
    logWidgetFlow('🖼️', 'direct:skip', 'modelo de imagen — delegando al proxy AgentFlowhub para text-to-image', {
      agentId: id,
      model: agentModel,
    });
    return null;
  }

  const hubId = typeof ca.agentHubId === 'string' ? ca.agentHubId.trim() : '';
  if (hubId) {
    // Respaldo (guardar el agente ya sincroniza): no frena el mensaje. Antes se esperaba
    // aquí y, si el PUT fallaba, cada mensaje pagaba ~1 s de más.
    void syncHubCatalogFromLandingAgentDoc(
      ca as Parameters<typeof syncHubCatalogFromLandingAgentDoc>[0],
      { skipIfUnchanged: true },
    ).catch(() => {});
  }

  const resolvedModel = (typeof ca.model === 'string' && ca.model.trim()) ? ca.model.trim() : 'gemini-2.5-flash';
  // Inferir provider desde prefijo del modelo para ser agnóstico al modelo configurado
  function inferReplyProvider(model: string): string {
    const m = model.toLowerCase();
    if (m.startsWith('claude') || m.startsWith('anthropic/')) return 'anthropic';
    if (m.startsWith('hf/')) return 'huggingface';
    if (m.startsWith('vx/')) return 'vertex';
    if (m.startsWith('deepseek')) return 'deepseek';
    return 'vertex';
  }

  const bodySystemOverride =
    typeof parsed.systemPromptOverride === 'string' ? parsed.systemPromptOverride.trim() : '';
  let resolvedSystemPrompt =
    bodySystemOverride || (typeof ca.systemPrompt === 'string' ? ca.systemPrompt : '');
  if (
    params.visionEnrichment?.analyses?.length &&
    !resolvedSystemPrompt.includes('[CAPACIDAD DE VISIÓN')
  ) {
    const visionBlock = buildVisionSessionBlock(params.visionEnrichment);
    resolvedSystemPrompt = `${resolvedSystemPrompt.trim()}\n\n${VISION_SYSTEM_INSTRUCTIONS}\n\n${visionBlock}`.trim();
  }

  const visitorEmail =
    typeof parsed.visitorEmail === 'string' ? parsed.visitorEmail.trim().toLowerCase() : '';
  const visitorName = typeof parsed.visitorName === 'string' ? parsed.visitorName.trim() : '';
  const pageLine = currentViewBlock(parsed.pagePath, parsed.pageTitle);
  const appMapBlock = appMapContextBlock(params.appMap, typeof parsed.pagePath === 'string' ? parsed.pagePath : '');
  const screenBlock = params.screenContextEnabled ? screenContextBlock(parsed.screenContext) : '';
  const sessionContextBlock = [
    typeof parsed.sessionContextBlock === 'string' ? parsed.sessionContextBlock.trim() : '',
    pageLine,
    appMapBlock,
    screenBlock,
    flowContextBlock(parsed.flowContext),
  ]
    .filter(Boolean)
    .join('\n');
  const chatSessionId = typeof parsed.sessionId === 'string' ? parsed.sessionId.trim() : '';
  const visitorUserId =
    typeof parsed.visitorUserId === 'string' ? parsed.visitorUserId.trim() : '';
  /** Visitante anónimo del widget: sin él la memoria no sobrevive a la sesión. */
  const visitorId = typeof parsed.visitorId === 'string' ? parsed.visitorId.trim() : '';
  /**
   * Identidad del cliente final verificada por la ruta (firma HMAC del widget). Llega SOLO como
   * parámetro: lo que traiga el cuerpo del navegador se ignora siempre.
   */
  const verifiedIdentity = sanitizeVerifiedIdentity(params.verifiedIdentity);

  const payload = {
    agentId: typeof parsed.agentId === 'string' && parsed.agentId.trim() ? parsed.agentId.trim() : id,
    message: promptForModel,
    history: Array.isArray(parsed.history)
      ? parsed.history
          .map((h) => {
            if (!h || typeof h !== 'object') return null;
            const roleRaw = String((h as { role?: unknown }).role || '');
            const role =
              roleRaw === 'user' ? 'user' : roleRaw === 'model' || roleRaw === 'assistant' ? 'model' : '';
            const content = (h as { content?: unknown }).content;
            if (!role || typeof content !== 'string') return null;
            return { role: role as 'user' | 'model', content };
          })
          .filter((h): h is { role: 'user' | 'model'; content: string } => Boolean(h))
      : [],
    model: resolvedModel,
    systemPrompt: resolvedSystemPrompt,
    enabledToolIds: Array.isArray(ca.enabledMcpToolIds) ? ca.enabledMcpToolIds : [],
    replyProvider: inferReplyProvider(resolvedModel),
    ...(typeof ca.inferenceTemperature === 'number' ? { temperature: ca.inferenceTemperature } : {}),
    ...(typeof ca.inferenceMaxTokens === 'number' ? { maxTokens: ca.inferenceMaxTokens } : {}),
    hubspotAutoCaptureContacts:
      ca.hubspotAutoCaptureContacts === true || Boolean(visitorEmail && visitorName),
    ...(visitorEmail ? { visitorEmail } : {}),
    ...(visitorName ? { visitorName } : {}),
    ...(sessionContextBlock ? { sessionContextBlock } : {}),
    ...(chatSessionId ? { sessionId: chatSessionId } : {}),
    ...(visitorUserId ? { visitorUserId } : {}),
    ...(visitorId ? { visitorId } : {}),
    ...(verifiedIdentity ? { verifiedIdentity } : {}),
    // Banco de pruebas: el hub simula las herramientas que escriben y no captura leads.
    ...(params.sandbox === true ? { sandbox: true } : {}),
    ...(params.identityStatus ? { identityStatus: params.identityStatus } : {}),
    ...(params.clientOrigin ? { clientOrigin: params.clientOrigin.slice(0, 200) } : {}),
  };

  const url = `${hubBase.replace(/\/$/, '')}/api/mcp/widget-chat${params.onStatus ? '/stream' : ''}`;
  logWidgetFlow('📡', 'direct:fetch', 'llamando hub MCP', {
    url,
    enabledToolCount: payload.enabledToolIds.length,
    stream: Boolean(params.onStatus),
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...hubCreateHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });

  if (params.onStatus && res.ok && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let donePayload: DirectMcpWidgetChatResult | null = null;

    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buf += decoder.decode(chunk.value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() ?? '';
      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith('data:')) continue;
        let evt: {
          type?: string;
          phase?: string;
          message?: string;
          reply?: string;
          text?: string;
          toolsUsed?: string[];
          toolRounds?: number;
          usage?: unknown;
          code?: string;
        };
        try {
          evt = JSON.parse(line.slice(5).trim()) as typeof evt;
        } catch {
          continue;
        }
        if (evt.type === 'status' && typeof evt.message === 'string') {
          params.onStatus(typeof evt.phase === 'string' ? evt.phase : 'hub', evt.message);
        } else if (evt.type === 'token' && typeof evt.text === 'string') {
          // Streaming real del hub (ya saneado allí); `done` sigue trayendo la respuesta final.
          if (evt.text) params.onToken?.(evt.text);
        } else if (evt.type === 'token_reset') {
          params.onTokenReset?.();
        } else if (evt.type === 'done' && typeof evt.reply === 'string') {
          donePayload = {
            reply: stripLeakedToolCalls(evt.reply).text,
            toolsUsed: evt.toolsUsed,
            toolRounds: evt.toolRounds,
            usage: parseHubModelUsage(evt.usage),
          };
        } else if (evt.type === 'error') {
          if (typeof evt.message === 'string' && evt.message.includes(NO_MCP_TOOLS_CODE) && params.outcome) {
            params.outcome.noMcpTools = true;
          }
          logWidgetFlow('❌', 'direct:hubStream', 'error SSE del hub', {
            code: evt.code,
            message: evt.message,
          });
          return null;
        }
      }
    }

    if (!donePayload?.reply) {
      logWidgetFlow('❌', 'direct:hubStream', 'SSE sin evento done');
      return null;
    }

    logWidgetFlow('✅', 'direct:ok', 'respuesta MCP (stream)', {
      replyLen: donePayload.reply.length,
      toolsUsed: donePayload.toolsUsed ?? [],
      toolRounds: donePayload.toolRounds,
      ...widgetToolsProbe(donePayload.toolsUsed),
      inventory: widgetInventoryReplyProbe(donePayload.reply),
    });
    return donePayload;
  }

  const rawText = await res.text();
  if (!res.ok) {
    if (rawText.includes(NO_MCP_TOOLS_CODE) && params.outcome) params.outcome.noMcpTools = true;
    logWidgetFlow('❌', 'direct:hubHttp', 'AIBackHub respondió error', {
      status: res.status,
      bodyHead: rawText.slice(0, 200),
    });
    console.warn('[widget-chat-direct-mcp] hub MCP failed', res.status, rawText.slice(0, 400));
    return null;
  }

  let json: {
    success?: boolean;
    data?: { text?: string; toolsUsed?: string[]; toolRounds?: number; usage?: unknown };
  };
  try {
    json = JSON.parse(rawText) as typeof json;
  } catch {
    logWidgetFlow('❌', 'direct:parse', 'respuesta no es JSON', { bodyHead: rawText.slice(0, 120) });
    return null;
  }

  const data = json?.data;
  if (!data || typeof data.text !== 'string') {
    logWidgetFlow('❌', 'direct:parse', 'JSON sin data.text', { success: json?.success });
    return null;
  }

  logWidgetFlow('✅', 'direct:ok', 'respuesta MCP', {
    replyLen: data.text.length,
    toolsUsed: data.toolsUsed ?? [],
    toolRounds: data.toolRounds,
    ...widgetToolsProbe(data.toolsUsed),
    inventory: widgetInventoryReplyProbe(data.text),
  });

  return {
    reply: stripLeakedToolCalls(data.text ?? '').text,
    toolsUsed: data.toolsUsed,
    toolRounds: data.toolRounds,
    usage: parseHubModelUsage(data.usage),
  };
}
