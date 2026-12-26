import { NextRequest, NextResponse } from 'next/server';
import { adminEmail } from '@/lib/auth';
import { describeError, InputError, publicOrder } from '@/lib/firsty';
import { previewInstallEmail, sendInstallEmail } from '@/lib/firsty/email';
import { getOrder } from '@/lib/firsty/store';

/**
 * POST: email the customer of one order what they need to install the eSIM
 * (install buttons, the QR code, the manual values). Optional body { to } sends
 * it to another address than the one on the order; { preview: true } returns the
 * email's HTML without sending anything.
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 90;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await adminEmail(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    /* no body: the address on the order is used */
  }
  const { id } = await params;
  try {
    // { preview: true }: the email as it would be sent, without sending it.
    if (body?.preview === true) return NextResponse.json({ ok: true, html: await previewInstallEmail(id) }, { headers: NO_STORE });
    const sent = await sendInstallEmail(id, typeof body?.to === 'string' ? body.to.slice(0, 200) : '');
    if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: 424, headers: NO_STORE });
    const order = getOrder(id);
    return NextResponse.json({ ok: true, to: sent.to, order: order ? publicOrder(order) : null }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400, headers: NO_STORE });
    return NextResponse.json(describeError(e), { status: 424, headers: NO_STORE });
  }
}
