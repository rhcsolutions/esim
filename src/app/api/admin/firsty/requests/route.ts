import { NextRequest, NextResponse } from 'next/server';
import { adminEmail } from '@/lib/auth';
import { describeError, InputError, publicOrder } from '@/lib/firsty';
import { approveRequest, declineRequest, handledBusiness } from '@/lib/firsty/register';
import { formatGiftCode, listRegistrations } from '@/lib/firsty/store';

/**
 * What visitors sent from the public eSIM page, for /admin.
 *   GET  the latest registrations: requests waiting for a decision, and gift codes used
 *   POST { id, action: 'approve', esimVariant, planReference, confirmPaid }  order that plan and email the eSIM
 *        { id, action: 'decline' }                                          nothing is ordered
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const admin = (request: NextRequest) => adminEmail(request);
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

const list = () => listRegistrations(200).map(({ ip: _ip, ...r }) => ({ ...r, giftCode: r.giftCode ? formatGiftCode(r.giftCode) : '' }));

export async function GET(request: NextRequest) {
  if (!(await admin(request))) return denied();
  return NextResponse.json({ registrations: list() }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const by = await admin(request);
  if (!by) return denied();
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE });
  }
  const id = String(body?.id || '');
  try {
    if (body?.action === 'decline') {
      declineRequest(id, by);
      return NextResponse.json({ ok: true, registrations: list() }, { headers: NO_STORE });
    }
    if (body?.action === 'handled') {
      handledBusiness(id, by);
      return NextResponse.json({ ok: true, registrations: list() }, { headers: NO_STORE });
    }
    if (body?.action === 'approve') {
      const r = await approveRequest(id, body, by);
      return NextResponse.json({ ok: true, order: publicOrder(r.order), emailed: r.emailed, registrations: list() }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message, registrations: list() }, { status: 400, headers: NO_STORE });
    return NextResponse.json({ ...describeError(e), registrations: list() }, { status: 424, headers: NO_STORE });
  }
}
