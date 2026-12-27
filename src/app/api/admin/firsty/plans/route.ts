import { NextRequest, NextResponse } from 'next/server';
import { adminEmail, superOf } from '@/lib/auth';
import { describeError, InputError, plansFor } from '@/lib/firsty';

/**
 * The plans of one eSIM type for one destination, for /admin.
 *   GET ?variant=<eSIM type>&destination=<two-letter country code | global>
 * Read-only. Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  if (!(await adminEmail(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

  const q = request.nextUrl.searchParams;
  try {
    const { plans, more } = await plansFor(q.get('variant'), q.get('destination'));
    // What a plan costs us is for those who set the prices.
    return NextResponse.json({ plans: superOf(request) ? plans : plans.map(({ cost: _c, ...p }) => p), more }, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400, headers: NO_STORE });
    const info = describeError(e);
    return NextResponse.json({ error: info.error }, { status: 424, headers: NO_STORE });
  }
}
