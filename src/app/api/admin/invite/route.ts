import { NextResponse } from 'next/server';
import { acceptInvite, invitedBy, noteFailure, passwordProblem, sessionCookie, startSession, tooManyFailures } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';

/** POST { token, password }: use an invitation or password link, and sign in. The link works once. */
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };
const no = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function POST(request: Request) {
  const body: any = await request.json().catch(() => ({}));
  const ip = getClientIp((n) => request.headers.get(n)) || 'unknown';
  if (tooManyFailures(`ip:${ip}`, 20)) return no(429, 'Too many wrong tries. Wait 15 minutes and try again.');
  const token = String(body?.token || '');
  if (!invitedBy(token)) {
    noteFailure(`ip:${ip}`);
    return no(410, 'This link has expired or was already used. Ask for a new one.');
  }
  const password = String(body?.password || '');
  const problem = passwordProblem(password);
  if (problem) return no(400, problem);
  const who = acceptInvite(token, password);
  if (!who) return no(410, 'This link has expired or was already used. Ask for a new one.');
  // An account with two-step sign-in still needs its code: the link alone does not sign in.
  if (who.totpOn) return NextResponse.json({ ok: true, next: '/admin/login' }, { headers: NO_STORE });
  const s = startSession(who.id, ip);
  return NextResponse.json({ ok: true, next: '/admin/account?welcome=1' }, { headers: { ...NO_STORE, 'Set-Cookie': sessionCookie(s.token, s.maxAge) } });
}
