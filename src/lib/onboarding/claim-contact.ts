/**
 * Datos de contacto del paso final de /crear. Correo obligatorio (a qué cuenta va el agente);
 * celular/WhatsApp opcional. Puro y sin dependencias para poder testearlo.
 */

export type ClaimContact = { name: string; email: string; phone: string };

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;

export function normalizeClaimEmail(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase().slice(0, 254) : '';
}

/** Deja + y dígitos; vacío si no parece un teléfono (7–15 dígitos, E.164). */
export function normalizeClaimPhone(v: unknown): string {
  if (typeof v !== 'string') return '';
  const raw = v.trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return (raw.startsWith('+') ? '+' : '') + digits;
}

export function parseClaimContact(
  body: unknown,
): { ok: true; contact: ClaimContact } | { ok: false; error: string; field: 'email' | 'phone' | 'name' } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const email = normalizeClaimEmail(b.email);
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Escribe un correo válido.', field: 'email' };
  const rawPhone = typeof b.phone === 'string' ? b.phone.trim() : '';
  const phone = normalizeClaimPhone(rawPhone);
  if (rawPhone && !phone) return { ok: false, error: 'Revisa el número de WhatsApp (con código de país).', field: 'phone' };
  const name = typeof b.name === 'string' ? b.name.replace(/[<>]/g, '').trim().slice(0, 80) : '';
  return { ok: true, contact: { name, email, phone } };
}

export const ONBOARDING_CODE_TTL_MS = 15 * 60 * 1000;
export const ONBOARDING_CODE_MAX_ATTEMPTS = 5;

/** Código ingresado: 6 dígitos (tolera espacios). Vacío si no lo es. */
export function normalizeOnboardingCode(v: unknown): string {
  const d = typeof v === 'string' ? v.replace(/\s/g, '') : '';
  return /^\d{6}$/.test(d) ? d : '';
}
