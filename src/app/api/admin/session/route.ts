import { NextResponse } from 'next/server';
import { accountOf, burnPasswordCheck, checkPassword, clearFailures, endSession, findAdmin, homeOf, noteFailure, sessionCookie, sessionTokenOf, startSession, tooManyFailures, useTotp, SESSION_COOKIE } from '@/lib/auth';
import { signInCheckOn, verifyTurnstileToken } from '@/lib/turnstile';
import { getClientIp } from '@/lib/client-ip';

/**
 * Admin sign-in and sign-out.
 *   POST   { email, password, code }  sign in (the code is asked for when two-step sign-in is on)
 *   DELETE                            sign out
 * Wrong details always get the same answer, and after 5 wrong tries for an
 * account (20 from one address) sign-in waits 15 minutes.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const WRONG = 'Those details are not right.';

export async function POST(request: Request) {
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400, headers: NO_STORE });
  }
  const email = String(body?.email || '').trim().toLowerCase().slice(0, 200);
  const password = String(body?.password || '').slice(0, 300);
  const code = String(body?.code || '').slice(0, 12);
  const ip = getClientIp((n) => request.headers.get(n)) || 'unknown';
  const keys = { acct: `acct:${email}`, ip: `ip:${ip}` };
  if (tooManyFailures(keys.acct, 5) || tooManyFailures(keys.ip, 20)) {
    return NextResponse.json({ ok: false, error: 'Too many wrong tries. Wait 15 minutes and try again.' }, { status: 429, headers: NO_STORE });
  }

  if (signInCheckOn()) {
    const v = await verifyTurnstileToken(String(body?.turnstileToken || ''));
    // Only a bad token stops a sign-in. When the check itself is broken (a wrong key, Cloudflare
    // not answering), the password, the code and the limits above still stand: nobody is locked out.
    if (!v.success && /^(missing-input-response|invalid-input-response|timeout-or-duplicate)$/.test(v.error || '')) {
      return NextResponse.json({ ok: false, error: 'The security check did not pass. Wait for it to finish and try again.' }, { status: 403, headers: NO_STORE });
    }
  }

  const admin = email ? findAdmin(email) : null;
  // The password check runs whether or not the account exists, so both take as long.
  const passwordOk = admin?.hasPassword ? checkPassword(admin.id, password) : (burnPasswordCheck(password), false);
  const ok = !!admin && admin.hasPassword && passwordOk && (!admin.totpOn || useTotp(admin.id, code));
  if (!ok || !admin) {
    noteFailure(keys.acct);
    noteFailure(keys.ip);
    return NextResponse.json({ ok: false, error: WRONG }, { status: 401, headers: NO_STORE });
  }
  clearFailures(keys.acct);
  const s = startSession(admin.id, ip);
  return NextResponse.json({ ok: true, next: admin.totpOn ? homeOf(admin) : '/admin/account?welcome=1' }, { headers: { ...NO_STORE, 'Set-Cookie': sessionCookie(s.token, s.maxAge) } });
}

export async function DELETE(request: Request) {
  if (accountOf(request)) endSession(sessionTokenOf(request));
  return NextResponse.json({ ok: true }, { headers: { ...NO_STORE, 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } });
}
