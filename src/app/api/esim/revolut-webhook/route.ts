import { NextResponse, after } from 'next/server';
import { receiveRevolutDelivery } from '@/lib/firsty/payments';

/**
 * Revolut posts order events for the store here. Each delivery's signature is
 * checked, and the order is then read from Revolut itself. Ordering the eSIM
 * happens after the answer.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  const raw = await request.text();
  const { status, work } = raw.length > 100_000 ? { status: 400, work: undefined } : await receiveRevolutDelivery(raw, request.headers.get('revolut-signature'), request.headers.get('revolut-request-timestamp'));
  if (work) after(() => work().catch((e) => console.error('[esim payment]', e instanceof Error ? e.message : e)));
  return new NextResponse(null, { status, headers: { 'Cache-Control': 'no-store' } });
}
