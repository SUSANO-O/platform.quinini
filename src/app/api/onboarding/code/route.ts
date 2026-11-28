/**
 * POST /api/onboarding/code — /crear: envía un código de 6 dígitos al correo antes de crear la cuenta.
 * Body: { email, cfToken? }. Responde igual exista o no una cuenta con ese correo.
 * El código se valida en /api/onboarding/claim (15 min, 5 intentos; se guarda solo el hash).
 */

import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connection';
import { OnboardingEmailCode } from '@/lib/db/models';
import { generateEmailChangeCode } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/rate-limit';
import { verifyTurnstile } from '@/lib/turnstile';
import { parseClaimContact, ONBOARDING_CODE_TTL_MS } from '@/lib/onboarding/claim-contact';
import { hashOnboardingCode } from '@/lib/onboarding/onboarding-code';
import { sendOnboardingCodeEmail } from '@/lib/email';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitAsync('onboarding-code', ip, 8, 60 * 60 * 1000);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Demasiados intentos. Espera un rato e inténtalo de nuevo.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } },
    );
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseClaimContact({ email: body?.email });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
  const { email } = parsed.contact;

  if (!(await verifyTurnstile(typeof body?.cfToken === 'string' ? body.cfToken : undefined, ip))) {
    return NextResponse.json({ error: 'Verificación de seguridad fallida. Recarga e intenta de nuevo.' }, { status: 400 });
  }
  // Máx. 4 códigos por hora a un mismo correo (no sirve para bombardear a nadie).
  const rlMail = await checkRateLimitAsync('onboarding-code-email', email, 4, 60 * 60 * 1000);
  if (!rlMail.success) {
    return NextResponse.json({ error: 'Ya enviamos varios códigos a este correo. Revisa tu bandeja o espera un rato.' }, { status: 429 });
  }

  const code = generateEmailChangeCode();
  await connectDB();
  await OnboardingEmailCode.findOneAndUpdate(
    { email },
    { $set: { codeHash: hashOnboardingCode(code, email), expiresAt: new Date(Date.now() + ONBOARDING_CODE_TTL_MS), attempts: 0 } },
    { upsert: true },
  );
  const sent = await sendOnboardingCodeEmail(email, code).catch(() => null);
  if (!sent?.ok) {
    console.error('[onboarding/code] código no enviado');
    return NextResponse.json({ error: 'No pudimos enviar el código. Revisa el correo e intenta de nuevo.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
