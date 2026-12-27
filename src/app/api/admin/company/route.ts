import { NextResponse, after } from 'next/server';
import { managerOf } from '@/lib/auth';
import { describeError, InputError } from '@/lib/firsty';
import { sendInstallEmail } from '@/lib/firsty/email';
import { companyOrders, companyShop, companyWorkerOrder, startBatch } from '@/lib/firsty/payments';

/**
 * A company's own page, for its manager only. Everything is limited to the
 * manager's company, which is read from the session and never from the request.
 *   GET   plans and prices, what is owed on account, the company's orders
 *   POST  { action: 'buy', offerId, provider, amount, workers: [{ name, email }] }
 *         { action: 'email', id }   send a worker's install email again
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
const NO_STORE = { 'Cache-Control': 'private, no-store' };
const no = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });

export async function GET(request: Request) {
  const m = managerOf(request);
  if (!m) return no(401, 'Unauthorized');
  return NextResponse.json({ company: { name: m.company.name, currency: m.company.currency }, ...companyShop(m.company), orders: companyOrders(m.company.id) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const m = managerOf(request);
  if (!m) return no(401, 'Unauthorized');
  const body: any = await request.json().catch(() => ({}));
  try {
    if (body?.action === 'buy') {
      const r = await startBatch(body, m.me, m.company);
      if (r.error) return no(r.status, r.error);
      const { work } = r;
      if (work) after(() => work().catch((e) => console.error('[company order]', e instanceof Error ? e.message : e)));
      return NextResponse.json({ ok: true, checkoutUrl: r.checkoutUrl || '' }, { headers: NO_STORE });
    }
    if (body?.action === 'email') {
      const orderId = companyWorkerOrder(m.company.id, String(body?.id || ''));
      if (!orderId) return no(404, 'This eSIM is not ready yet.');
      const sent = await sendInstallEmail(orderId);
      return sent.ok ? NextResponse.json({ ok: true, message: `Sent to ${sent.to}.` }, { headers: NO_STORE }) : no(424, 'The email could not be sent.');
    }
    return no(400, 'Unknown action');
  } catch (e) {
    return no(e instanceof InputError ? 400 : 424, e instanceof InputError ? e.message : describeError(e).error);
  }
}
