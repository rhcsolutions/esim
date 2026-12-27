import { NextResponse } from 'next/server';
import { sameOrigin } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { readEmail } from '@/lib/customer-input';
import { canBuy, checkCustomerPassword, customerOf, redeemCode, SIGNED_OUT, signInCustomer, signOutCustomer } from '@/lib/customers';
import { verifyTurnstileToken } from '@/lib/turnstile';

/**
 * Customer sign-in, second half, and sign-out.
 *   POST   { id, code }                           the emailed code: signs in, and creates the account the first time
 *   POST   { email, password, turnstileToken }    for those who set a password
 *   DELETE                sign this device out
 *   DELETE ?others=1      sign every other device out
 * Every wrong detail gets the same answer.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const no = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return no(403, 'Bad request.');
  const body: any = await request.json().catch(() => null);
  const agent = request.headers.get('user-agent') || '';
  let done: ReturnType<typeof signInCustomer>;
  if (typeof body?.password === 'string') {
    if (!(await verifyTurnstileToken(String(body.turnstileToken || ''))).success) return no(403, 'Security verification failed. Please try again.');
    const found = checkCustomerPassword(readEmail(body.email), body.password.slice(0, 200), getClientIp((n) => request.headers.get(n)) || 'unknown');
    if (found === 'wait') return no(429, 'Too many attempts. Wait 15 minutes, or sign in with an emailed code.');
    if (!found) return no(401, 'The email address or the password is not right.');
    done = signInCustomer(found.email, agent);
  } else {
    const code = String(body?.code || '').replace(/\s/g, '');
    const proven = /^\d{6}$/.test(code) ? redeemCode(String(body?.id || '').slice(0, 64), code) : null;
    if (!proven) return no(401, 'This code is not right, or it has expired.');
    done = signInCustomer(proven.email, agent, proven.details);
  }
  return NextResponse.json({ ok: true, complete: canBuy(done.customer) }, { headers: { ...NO_STORE, 'Set-Cookie': done.cookie } });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return no(403, 'Bad request.');
  const others = new URL(request.url).searchParams.get('others') === '1';
  const me = customerOf(request);
  if (me) signOutCustomer(request, me.id, others);
  return NextResponse.json({ ok: true }, { headers: others && me ? NO_STORE : { ...NO_STORE, 'Set-Cookie': SIGNED_OUT } });
}
