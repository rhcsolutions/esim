import { NextRequest, NextResponse, after } from 'next/server';
import { adminEmail } from '@/lib/auth';
import { describeError, getHandover, InputError, publicOrder, retryOrder } from '@/lib/firsty';
import { announceOrder } from '@/lib/firsty/report';
import { installUrl, sendInstallEmail } from '@/lib/firsty/email';
import { ensureInstallToken } from '@/lib/firsty/store';

/**
 * One eSIM order.
 *   GET  what the customer needs to install it (activation code, QR, links), read from Firsty now
 *   POST finish an order that stopped half way (never orders twice)
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const isAdmin = async (request: NextRequest) => !!(await adminEmail(request));

function failure(e: unknown) {
  if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400, headers: NO_STORE });
  return NextResponse.json(describeError(e), { status: 502, headers: NO_STORE });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  try {
    const { id } = await params;
    const handover = await getHandover(id);
    // The customer's own install page, for copying into a message.
    const token = ensureInstallToken(id);
    return NextResponse.json({ ...handover, installPageUrl: token ? installUrl(token) : '' }, { headers: NO_STORE });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  try {
    const order = await retryOrder((await params).id);
    after(async () => {
      await announceOrder(order);
      // An order from the public page that is finished only now: the customer still needs their email.
      if (order.status === 'complete' && order.source !== 'admin' && !order.emailedAt && order.customerEmail) await sendInstallEmail(order.id).catch(() => null);
    });
    return NextResponse.json({ order: publicOrder(order) }, { headers: NO_STORE });
  } catch (e) {
    return failure(e);
  }
}
