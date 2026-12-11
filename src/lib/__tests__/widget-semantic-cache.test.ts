import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/aibackhub-sync', () => ({ hubCreateHeaders: () => ({}), hubFetch: vi.fn() }));

const { semanticTurnFromBody } = await import('@/lib/widget-semantic-cache');

describe('semanticTurnFromBody', () => {
  it('turno genérico', () => {
    expect(semanticTurnFromBody('dental', { message: ' ¿Qué servicios ofrecen? ', history: [] })).toEqual({
      agentId: 'dental',
      message: '¿Qué servicios ofrecen?',
      historyLength: 0,
      hasVerifiedIdentity: false,
      hasSessionContext: false,
      sandbox: false,
    });
  });
  it('marca identidad, historial, página y sandbox', () => {
    const t = semanticTurnFromBody('a', {
      message: 'hola que tal',
      history: [{ role: 'user', content: 'x' }],
      verifiedIdentity: { sub: '1' },
      pagePath: '/cuenta',
      sandbox: true,
    })!;
    expect(t.historyLength).toBe(1);
    expect(t.hasVerifiedIdentity).toBe(true);
    expect(t.hasSessionContext).toBe(true);
    expect(t.sandbox).toBe(true);
  });
  it('sin mensaje o sin agente → null', () => {
    expect(semanticTurnFromBody('a', { message: '  ' })).toBeNull();
    expect(semanticTurnFromBody('', { message: 'hola' })).toBeNull();
  });
});
