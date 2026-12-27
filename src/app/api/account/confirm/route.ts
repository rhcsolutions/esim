import { NextResponse } from 'next/server';
import { sendCode } from '@/lib/account-emails';
import { getClientIp } from '@/lib/client-ip';
import { checkCustomerPassword, confirmSession, customerOf, newCode, redeemCode } from '@/lib/customers';

/**
 * "Is it really you?", before the password, the address or the account itself changes.
 *   POST { locale }       email a code to the account's own address
 *   PUT  { id, code }     that code, or
 *   PUT  { password }     the password: opens those changes for 15 minutes, in this session only
 */
export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const me = customerOf(request);
  if (!me) return answer(401, { ok: false, message: 'Sign in again.' });
  const body: any = await request.json().catch(() => null);
  const made = newCode(me.email, getClientIp((n) => request.headers.get(n)) || 'unknown', `confirm:${me.id}`);
  if (!made) return answer(429, { ok: false, message: 'Too many attempts. Try again in an hour.' });
  if (!(await sendCode(me.email, made.code, 'confirm', body?.locale))) return answer(424, { ok: false, message: 'We could not send the email just now. Please try again later.' });
  return answer(200, { ok: true, id: made.id });
}

export async function PUT(request: Request) {
  const me = customerOf(request);
  if (!me) return answer(401, { ok: false, message: 'Sign in again.' });
  const body: any = await request.json().catch(() => null);
  if (typeof body?.password === 'string') {
    const found = checkCustomerPassword(me.email, body.password.slice(0, 200), getClientIp((n) => request.headers.get(n)) || 'unknown');
    if (found === 'wait') return answer(429, { ok: false, message: 'Too many attempts. Wait 15 minutes, or sign in with an emailed code.' });
    if (!found) return answer(400, { ok: false, message: 'The password is not right.' });
  } else {
    const code = String(body?.code || '').replace(/\s/g, '');
    const proven = /^\d{6}$/.test(code) ? redeemCode(String(body?.id || '').slice(0, 64), code, `confirm:${me.id}`) : null;
    if (proven?.email !== me.email) return answer(400, { ok: false, message: 'This code is not right, or it has expired.' });
  }
  confirmSession(request);
  return answer(200, { ok: true });
}
