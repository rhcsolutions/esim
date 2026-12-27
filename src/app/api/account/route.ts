import { NextResponse } from 'next/server';
import { customerOf, deleteCustomer, renameCustomer, SIGNED_OUT } from '@/lib/customers';

/**
 * The signed-in customer's own account.
 *   PATCH  { name }   change the name
 *   DELETE            delete the account (orders stay: they are business records)
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const signedOut = () => NextResponse.json({ ok: false, message: 'Sign in again.' }, { status: 401, headers: NO_STORE });

export async function PATCH(request: Request) {
  const me = customerOf(request);
  if (!me) return signedOut();
  const body: any = await request.json().catch(() => null);
  if (typeof body?.name !== 'string') return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400, headers: NO_STORE });
  renameCustomer(me.id, body.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const me = customerOf(request);
  if (!me) return signedOut();
  deleteCustomer(me);
  return NextResponse.json({ ok: true }, { headers: { ...NO_STORE, 'Set-Cookie': SIGNED_OUT } });
}
