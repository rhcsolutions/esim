import { NextResponse } from 'next/server';
import { sameOrigin } from '@/lib/auth';
import { customerOf, redeemCode, SIGNED_OUT, signInCustomer, signOutCustomer } from '@/lib/customers';

/**
 * Customer sign-in, second half, and sign-out.
 *   POST   { id, code }   the emailed code: signs in, and creates the account the first time
 *   DELETE                sign this device out
 *   DELETE ?others=1      sign every other device out
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  const body: any = await request.json().catch(() => null);
  const code = String(body?.code || '').replace(/\s/g, '');
  const email = sameOrigin(request) && /^\d{6}$/.test(code) ? redeemCode(String(body?.id || '').slice(0, 64), code) : '';
  if (!email) return NextResponse.json({ ok: false, message: 'This code is not right, or it has expired.' }, { status: 401, headers: NO_STORE });
  const { cookie } = signInCustomer(email, request.headers.get('user-agent') || '');
  return NextResponse.json({ ok: true }, { headers: { ...NO_STORE, 'Set-Cookie': cookie } });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 403, headers: NO_STORE });
  const others = new URL(request.url).searchParams.get('others') === '1';
  const me = customerOf(request);
  if (me) signOutCustomer(request, me.id, others);
  return NextResponse.json({ ok: true }, { headers: others && me ? NO_STORE : { ...NO_STORE, 'Set-Cookie': SIGNED_OUT } });
}
