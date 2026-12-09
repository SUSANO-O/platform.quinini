import { describe, expect, it } from 'vitest';
import { statusInfo } from './status';

describe('statusInfo', () => {
  it('traduce estados conocidos', () => {
    expect(statusInfo('new')).toEqual({ label: 'Nuevo', tone: 'info' });
    expect(statusInfo('converted').label).toBe('Convertido');
    expect(statusInfo('TRIALING').label).toBe('En prueba');
  });
  it('desconocidos y vacíos', () => {
    expect(statusInfo('custom_state')).toEqual({ label: 'Custom state', tone: 'neutral' });
    expect(statusInfo(null).label).toBe('—');
  });
});
