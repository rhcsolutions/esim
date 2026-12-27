import { NextResponse, after } from 'next/server';
import { accessTokenFits } from '@/lib/firsty/access';
import { announce, receiveAccessDelivery } from '@/lib/firsty/alerts';

/**
 * What eSIM Access tells about its eSIMs. It signs nothing: the secret is in
 * the address, which only it was given. It expects 200 at once.
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!accessTokenFits((await params).token)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  const raw = await request.text();
  const result = raw.length > 100_000 ? null : receiveAccessDelivery(raw);
  if (result) after(() => announce(result.event, result.order));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
