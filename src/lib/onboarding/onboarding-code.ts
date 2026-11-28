import { timingSafeEqual } from 'crypto';
import { hashEmailChangeCode } from '@/lib/auth';
import { OnboardingEmailCode } from '@/lib/db/models';
import { ONBOARDING_CODE_MAX_ATTEMPTS, normalizeOnboardingCode } from '@/lib/onboarding/claim-contact';

/** Hash del código ligado al correo (mismo esquema que el cambio de email, con prefijo propio). */
export function hashOnboardingCode(code: string, email: string): string {
  return hashEmailChangeCode(code, `onboarding:${email}`);
}

export type CodeCheck = 'ok' | 'invalid' | 'expired' | 'locked';

/** Valida y CONSUME el código del correo. Cuenta intentos fallidos; a los 5 hay que pedir otro. */
export async function consumeOnboardingCode(email: string, rawCode: unknown): Promise<CodeCheck> {
  const doc = (await OnboardingEmailCode.findOne({ email }).lean()) as
    | { _id: unknown; codeHash: string; expiresAt: Date; attempts?: number }
    | null;
  if (!doc || doc.expiresAt.getTime() < Date.now()) return 'expired';
  if ((doc.attempts ?? 0) >= ONBOARDING_CODE_MAX_ATTEMPTS) return 'locked';
  const code = normalizeOnboardingCode(rawCode);
  const a = Buffer.from(code ? hashOnboardingCode(code, email) : '');
  const b = Buffer.from(doc.codeHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await OnboardingEmailCode.updateOne({ _id: doc._id }, { $inc: { attempts: 1 } });
    return 'invalid';
  }
  // Un solo uso: si dos peticiones llegan a la vez, solo la que lo borra sigue.
  const del = await OnboardingEmailCode.deleteOne({ _id: doc._id, codeHash: doc.codeHash });
  return del.deletedCount === 1 ? 'ok' : 'expired';
}
