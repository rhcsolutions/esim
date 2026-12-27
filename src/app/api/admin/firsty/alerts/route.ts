import { NextRequest, NextResponse } from 'next/server';
import { adminEmail, superOf } from '@/lib/auth';
import { alertsStatus, disableAlerts, enableAlerts } from '@/lib/firsty/alerts';
import { dailyReport, sendDailyReport } from '@/lib/firsty/report';

/**
 * Alerts from Firsty (eSIM installed, active, plan used, cancelled), for /admin.
 *   GET    whether the site is registered with Firsty, and the latest events
 *   POST   { action: 'enable' }  register the site with Firsty and keep the signing secret
 *          { action: 'report' }  send the daily report now
 *          { action: 'preview' } the daily report as text, without sending it
 *   DELETE remove the registration at Firsty
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const isAdmin = async (request: NextRequest) => !!(await adminEmail(request));
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

export async function GET(request: NextRequest) {
  if (!(await isAdmin(request))) return denied();
  return NextResponse.json(alertsStatus(), { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  if (!(await isAdmin(request))) return denied();
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    /* no body: treated as an unknown action */
  }
  const action = String(body?.action || '');
  if (action === 'enable') {
    if (!superOf(request)) return NextResponse.json({ error: 'Only a super admin can do this.' }, { status: 403, headers: NO_STORE });
    const r = await enableAlerts();
    return NextResponse.json({ ...r, status: alertsStatus() }, { status: r.ok ? 200 : 424, headers: NO_STORE });
  }
  if (action === 'report') {
    const r = await sendDailyReport();
    return NextResponse.json({ ok: r.delivered, error: r.delivered ? '' : 'The report could not be delivered: neither Telegram nor email is set up, or both refused it.' }, { status: r.delivered ? 200 : 424, headers: NO_STORE });
  }
  if (action === 'preview') {
    const r = await dailyReport();
    return NextResponse.json({ ok: true, subject: r.subject, text: r.lines.join('\n') }, { headers: NO_STORE });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: NO_STORE });
}

export async function DELETE(request: NextRequest) {
  if (!superOf(request)) return denied();
  const r = await disableAlerts();
  return NextResponse.json({ ...r, status: alertsStatus() }, { status: r.ok ? 200 : 424, headers: NO_STORE });
}
