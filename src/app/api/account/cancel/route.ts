import { NextResponse } from 'next/server';
import { customerOf } from '@/lib/customers';
import { askCancel } from '@/lib/firsty/payments';

/** POST { id }: the customer asks to cancel an eSIM they have not installed. The owner decides; no money moves here. */
export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const me = customerOf(request);
  if (!me) return answer(401, { ok: false, message: 'Sign in again.' });
  const body: any = await request.json().catch(() => null);
  const problem = await askCancel(String(body?.id || ''), me);
  return problem ? answer(409, { ok: false, message: problem }) : answer(200, { ok: true });
}
