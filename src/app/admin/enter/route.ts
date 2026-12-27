import { NextResponse } from 'next/server';
import { createAdmin, sessionCookie, startSession } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { openEnvelope } from '@/lib/main-site';
import { publicUrl } from '@/lib/settings';

/**
 * Arriving from the main site's admin during the move: a link signed by the
 * main site signs its admin in here once (60 seconds, single use). The admin
 * then sets a password and two-step sign-in on /admin/account. After "Finish
 * the move" these links are refused.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('t');
  const opened = await openEnvelope(token, 'enter');
  const base = publicUrl();
  if (!opened.ok) return NextResponse.redirect(`${base}/admin/login?from=main&why=${opened.status}`, { status: 303, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  let admin;
  try {
    admin = createAdmin(String(opened.body.email || ''), String(opened.body.name || ''), 'super');
  } catch {
    return NextResponse.redirect(`${base}/admin/login?from=main&why=400`, { status: 303, headers: { 'Cache-Control': 'no-store' } });
  }
  const s = startSession(admin.id, getClientIp((n) => request.headers.get(n)));
  const to = admin.hasPassword && admin.totpOn ? '/admin' : '/admin/account?welcome=1';
  return new NextResponse(null, { status: 303, headers: { Location: `${base}${to}`, 'Set-Cookie': sessionCookie(s.token, s.maxAge), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
