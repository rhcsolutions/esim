import { NextRequest, NextResponse, after } from 'next/server';
import { adminEmail } from '@/lib/auth';
import { describeError, getOverview, InputError, orderEsim, publicOrder, type OrderInput } from '@/lib/firsty';
import { announceOrder } from '@/lib/firsty/report';

/**
 * Firsty eSIMs for /admin.
 *   GET  connection, eSIM types and plans (read from Firsty), eSIM count, our orders
 *   POST order an eSIM for a customer and put a package on it
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const admin = (request: NextRequest) => adminEmail(request);

export async function GET(request: NextRequest) {
  if (!(await admin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  const fresh = request.nextUrl.searchParams.get('fresh') === '1';
  return NextResponse.json(await getOverview(fresh), { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const by = await admin(request);
  if (!by) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE });
  }
  try {
    const input: OrderInput = {
      customerName: body?.customerName,
      customerEmail: body?.customerEmail,
      customerRef: body?.customerRef,
      note: body?.note,
      languageCode: body?.languageCode,
      esimVariant: body?.esimVariant,
      planReference: body?.planReference,
      confirmPaid: body?.confirmPaid === true,
    };
    const order = await orderEsim(input, by);
    // The owner hears about every order, placed or refused, once the answer has gone back.
    after(() => announceOrder(order));
    return NextResponse.json({ order: publicOrder(order) }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400, headers: NO_STORE });
    return NextResponse.json(describeError(e), { status: 502, headers: NO_STORE });
  }
}
