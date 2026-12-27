import { NextResponse } from 'next/server';
import { sendCode } from '@/lib/account-emails';
import { sameOrigin } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { newCode } from '@/lib/customers';
import { readDetails, readEmail } from '@/lib/customer-input';
import { verifyTurnstileToken } from '@/lib/turnstile';

/**
 * First half of signing in and of registering: proves the email address.
 *   POST { email, locale, turnstileToken }                                 sign in
 *   POST { email, name, country, terms: true, locale, turnstileToken, register: true }   register
 * Emails a 6-digit code and answers with the id it must come back with. The
 * answer is the same whether or not the address has an account.
 */
export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer(403, { ok: false, message: 'Bad request.' });
  const body: any = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return answer(400, { ok: false, message: 'Bad request.' });
  const read = body.register ? readDetails(body) : { details: null, problem: '' };
  if (read.problem) return answer(400, { ok: false, message: read.problem });
  if (body.register && body.terms !== true) return answer(400, { ok: false, message: 'Accept the terms to create an account.' });
  const email = readEmail(body.email);
  if (!email) return answer(400, { ok: false, message: 'That email address does not look right.' });
  const checked = await verifyTurnstileToken(String(body.turnstileToken || ''));
  if (!checked.success) return answer(403, { ok: false, message: 'Security verification failed. Please try again.' });

  const made = newCode(email, getClientIp((n) => request.headers.get(n)) || 'unknown', 'signin', read.details);
  if (!made) return answer(429, { ok: false, message: 'Too many attempts. Try again in an hour.' });
  if (!(await sendCode(email, made.code, 'signin', body.locale))) return answer(424, { ok: false, message: 'We could not send the email just now. Please try again later.' });
  return answer(200, { ok: true, id: made.id });
}
