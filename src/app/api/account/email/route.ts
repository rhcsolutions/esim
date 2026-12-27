import { after, NextResponse } from 'next/server';
import { sendCode, sendNotice } from '@/lib/account-emails';
import { getClientIp } from '@/lib/client-ip';
import { readEmail } from '@/lib/customer-input';
import { changeCustomerEmail, customerOf, isConfirmed, newCode, redeemCode } from '@/lib/customers';

/**
 * Move the account to another address. Only shortly after signing in or confirming.
 *   POST { email, locale }      email a code to the new address
 *   PUT  { id, code, locale }   that code: the account and its eSIMs move, the old address is told
 */
export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const me = customerOf(request);
  if (!me) return answer(401, { ok: false, message: 'Sign in again.' });
  if (!isConfirmed(request)) return answer(403, { ok: false, message: 'Confirm that it is you first.' });
  const body: any = await request.json().catch(() => null);
  const email = readEmail(body?.email);
  if (!email) return answer(400, { ok: false, message: 'That email address does not look right.' });
  if (email === me.email) return answer(400, { ok: false, message: 'This is already your address.' });
  const made = newCode(email, getClientIp((n) => request.headers.get(n)) || 'unknown', `email:${me.id}`);
  if (!made) return answer(429, { ok: false, message: 'Too many attempts. Try again in an hour.' });
  // Whether the new address has an account is only said to someone who can read its mail.
  if (!(await sendCode(email, made.code, 'email', body?.locale))) return answer(424, { ok: false, message: 'We could not send the email just now. Please try again later.' });
  return answer(200, { ok: true, id: made.id });
}

export async function PUT(request: Request) {
  const me = customerOf(request);
  if (!me) return answer(401, { ok: false, message: 'Sign in again.' });
  if (!isConfirmed(request)) return answer(403, { ok: false, message: 'Confirm that it is you first.' });
  const body: any = await request.json().catch(() => null);
  const code = String(body?.code || '').replace(/\s/g, '');
  const proven = /^\d{6}$/.test(code) ? redeemCode(String(body?.id || '').slice(0, 64), code, `email:${me.id}`) : null;
  if (!proven) return answer(400, { ok: false, message: 'This code is not right, or it has expired.' });
  const problem = changeCustomerEmail(request, me, proven.email);
  if (problem) return answer(409, { ok: false, message: problem });
  after(() => sendNotice(me.email, 'email', body?.locale));
  return answer(200, { ok: true });
}
