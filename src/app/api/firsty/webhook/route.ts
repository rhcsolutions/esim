import { NextResponse, after } from 'next/server';
import { announce, receiveDelivery } from '@/lib/firsty/alerts';

/**
 * Firsty's webhook deliveries: what happened to an eSIM or its plan.
 * No session: every delivery carries a signature, checked over the raw body.
 * Answers at once; the owner's alert goes out after the answer.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 100_000) return NextResponse.json({ error: 'Too large' }, { status: 400, headers: NO_STORE });

  const result = receiveDelivery((name) => request.headers.get(name), raw);
  if (result.event) {
    const { event, order } = result;
    after(() => announce(event, order));
  }
  return NextResponse.json({ ok: result.status === 200 }, { status: result.status, headers: NO_STORE });
}

export function GET() {
  return NextResponse.json({ error: 'POST only' }, { status: 405, headers: { Allow: 'POST', ...NO_STORE } });
}
