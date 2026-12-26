import { NextResponse } from 'next/server';
import { listOrders } from '@/lib/firsty/store';
import { applyImport, openEnvelope } from '@/lib/main-site';

/**
 * The move from rhcsolutions.com: the main site posts its eSIM settings and
 * data here, signed. Anything that is not signed by the main site, not meant
 * for this address, old, or sent twice is refused (see src/lib/main-site.ts).
 * Once the owner finishes the move this endpoint refuses everything.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 20_000_000) return NextResponse.json({ ok: false, error: 'Too large.' }, { status: 413, headers: NO_STORE });
  let envelope: unknown;
  try {
    envelope = JSON.parse(raw)?.envelope;
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400, headers: NO_STORE });
  }
  const opened = await openEnvelope(envelope, 'import');
  if (!opened.ok) return NextResponse.json({ ok: false, error: opened.why }, { status: opened.status, headers: NO_STORE });

  try {
    listOrders(1); // makes sure the tables exist
    const result = applyImport(opened.body);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (e) {
    console.error('[import]', e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: 'The data could not be saved. Nothing was changed.' }, { status: 500, headers: NO_STORE });
  }
}
