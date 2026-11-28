/**
 * POST /api/onboarding/claim — paso final de /crear: guarda el lead y le crea la cuenta al dueño.
 *
 * Body: { contact: { name?, email, phone? }, answers, code }  (code = el que envió /api/onboarding/code)
 * - Sin el código correcto del correo no se crea nada (correo validado ANTES de continuar).
 * - Correo nuevo → usuario (sin plan de pago, correo verificado) + agente + widget, AMBOS PAUSADOS
 *   hasta que abra el enlace del correo y fije su contraseña (eso verifica el correo y los activa).
 *   Así una cuenta falsa no gasta IA ni el correo de otra persona queda usable sin su confirmación.
 * - Correo ya registrado → no crea ni toca nada; le enviamos un correo para iniciar sesión.
 * La respuesta es la MISMA en ambos casos (no revela si un correo tiene cuenta).
 */

import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connection';
import { User, Lead, ClientAgent, Widget } from '@/lib/db/models';
import { hashPassword, generateSecureToken } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/rate-limit';
import { consumeOnboardingCode } from '@/lib/onboarding/onboarding-code';
import { parseClaimContact } from '@/lib/onboarding/claim-contact';
import { buildAgentFromQuiz } from '@/lib/onboarding/quiz-to-agent';
import { createAgentFromAnswers } from '@/lib/onboarding/provision-lead';
import { sendOnboardingWelcomeEmail, sendOnboardingExistingAccountEmail } from '@/lib/email';
import type { QuizAnswers } from '@/lib/onboarding/quiz-config';

export const runtime = 'nodejs';
export const maxDuration = 30;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const SENT = { ok: true, emailSent: true };

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimitAsync('onboarding-claim', ip, 5, 60 * 60 * 1000);
  if (!rl.success) {
    return NextResponse.json(
      { error: 'Demasiados intentos. Espera un rato e inténtalo de nuevo.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 });

  const parsed = parseClaimContact(body.contact);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
  const { name, email, phone } = parsed.contact;

  await connectDB();
  const check = await consumeOnboardingCode(email, body.code);
  if (check !== 'ok') {
    const msg =
      check === 'invalid' ? 'El código no es correcto. Revísalo e intenta de nuevo.'
      : check === 'locked' ? 'Demasiados intentos con este código. Pide uno nuevo.'
      : 'El código venció. Pide uno nuevo.';
    return NextResponse.json({ error: msg, field: 'code', reason: check }, { status: 400 });
  }

  const answers: QuizAnswers =
    body.answers && typeof body.answers === 'object' ? (body.answers as QuizAnswers) : {};
  const gen = buildAgentFromQuiz(answers);
  const businessName = str(answers.businessName, 120);

  const lead = await Lead.create({
    source: 'onboarding-quiz',
    status: 'new',
    businessName,
    businessType: str(answers.businessType, 40),
    goal: str(answers.goal, 40),
    tone: str(answers.tone, 40),
    language: str(answers.language, 20),
    collectFields: Array.isArray(answers.collectFields)
      ? answers.collectFields.filter((x): x is string => typeof x === 'string').slice(0, 10)
      : [],
    website: str(answers.website, 300),
    whatsapp: str(answers.whatsapp, 40),
    agentName: gen.name.slice(0, 160),
    answers,
    contactName: name,
    email,
    phone,
    userAgent: (req.headers.get('user-agent') ?? '').slice(0, 300),
  });

  const existing = (await User.findOne({ email }).select('_id').lean()) as { _id: unknown } | null;
  if (existing) {
    await Lead.updateOne({ _id: lead._id }, { existingAccount: true, userId: String(existing._id) });
    const r = await sendOnboardingExistingAccountEmail(email, gen.name).catch(() => null);
    if (!r?.ok) console.error('[onboarding/claim] correo (cuenta existente) no enviado');
    return NextResponse.json(SENT);
  }

  const resetToken = generateSecureToken();
  const user = await User.create({
    email,
    passwordHash: await hashPassword(generateSecureToken()),
    hashVersion: 'v2-bcrypt',
    displayName: (name || businessName || email.split('@')[0]).slice(0, 120),
    emailVerified: true, // validó el código enviado a este correo
    role: 'user',
    resetToken,
    resetTokenExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    pendingOnboarding: true,
  });
  const userId = String(user._id);

  let agentId = '';
  try {
    const agent = await createAgentFromAnswers({ userId, answers, withScrape: false });
    agentId = String(agent._id);
    await Promise.all([
      ClientAgent.updateOne({ _id: agent._id }, { status: 'disabled' }),
      Widget.updateOne({ _id: agent.widgetId }, { active: false }),
    ]);
  } catch (err) {
    console.error('[onboarding/claim] agente no creado', err instanceof Error ? err.message : err);
  }
  await Lead.updateOne({ _id: lead._id }, { userId, agentId: agentId || null });

  const sent = await sendOnboardingWelcomeEmail(email, user.displayName ?? '', gen.name, resetToken).catch(() => null);
  if (!sent?.ok) console.error('[onboarding/claim] correo de bienvenida no enviado');
  return NextResponse.json({ ...SENT, emailSent: Boolean(sent?.ok) });
}
