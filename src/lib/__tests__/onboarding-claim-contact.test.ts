import { describe, it, expect } from 'vitest';
import { parseClaimContact, normalizeClaimPhone, normalizeClaimEmail } from '@/lib/onboarding/claim-contact';

describe('parseClaimContact (/crear paso de contacto)', () => {
  it('exige correo válido', () => {
    expect(parseClaimContact({}).ok).toBe(false);
    expect(parseClaimContact({ email: 'no-es-correo' })).toMatchObject({ ok: false, field: 'email' });
    expect(parseClaimContact(null)).toMatchObject({ ok: false, field: 'email' });
  });
  it('WhatsApp es opcional', () => {
    expect(parseClaimContact({ email: 'Ana@Tienda.CO ' })).toEqual({
      ok: true,
      contact: { name: '', email: 'ana@tienda.co', phone: '' },
    });
  });
  it('normaliza el WhatsApp y rechaza uno mal escrito', () => {
    expect(parseClaimContact({ email: 'a@b.co', phone: '+57 300 123 4567' })).toMatchObject({
      ok: true, contact: { phone: '+573001234567' },
    });
    expect(parseClaimContact({ email: 'a@b.co', phone: '12' })).toMatchObject({ ok: false, field: 'phone' });
  });
  it('limpia el nombre', () => {
    const r = parseClaimContact({ email: 'a@b.co', name: '<b>Ana</b>' });
    expect(r.ok && r.contact.name).toBe('bAna/b');
  });
  it('helpers', () => {
    expect(normalizeClaimPhone(3001234567 as unknown)).toBe('');
    expect(normalizeClaimPhone('1'.repeat(16))).toBe('');
    expect(normalizeClaimEmail('  X@Y.Z ')).toBe('x@y.z');
  });
});

import { normalizeOnboardingCode, ONBOARDING_CODE_MAX_ATTEMPTS, ONBOARDING_CODE_TTL_MS } from '@/lib/onboarding/claim-contact';

describe('código de verificación de /crear', () => {
  it('acepta exactamente 6 dígitos (tolera espacios)', () => {
    expect(normalizeOnboardingCode('123 456')).toBe('123456');
    expect(normalizeOnboardingCode('12345')).toBe('');
    expect(normalizeOnboardingCode('12345a')).toBe('');
    expect(normalizeOnboardingCode(123456 as unknown)).toBe('');
  });
  it('límites razonables', () => {
    expect(ONBOARDING_CODE_MAX_ATTEMPTS).toBe(5);
    expect(ONBOARDING_CODE_TTL_MS).toBe(15 * 60 * 1000);
  });
});
