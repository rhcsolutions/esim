import { NextResponse, after } from 'next/server';
import { receiveStripeDelivery } from '@/lib/firsty/payments';

/**
 * Stripe posts payment events for the eSIM page here. Each delivery is
 * verified with the endpoint's signing secret before anything is read. Stripe
 * gets its answer at once; ordering the eSIM happens after it.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  const raw = await request.text();
  const result = receiveStripeDelivery(raw, request.headers.get('stripe-signature'));
  if (result.then) {
    const work = result.then;
    after(() => work().catch((e) => console.error('[esim payment]', e instanceof Error ? e.message : e)));
  }
  return new NextResponse(null, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
