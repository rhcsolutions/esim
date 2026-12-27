import { after, NextResponse } from 'next/server';
import { sendNotice } from '@/lib/account-emails';
import { readDetails } from '@/lib/customer-input';
import { completeCustomer, customerOf, deleteCustomer, isConfirmed, setCustomerPassword, SIGNED_OUT, updateCustomer } from '@/lib/customers';

/**
 * The signed-in customer's own account.
 *   PATCH  { name, country }                 change them
 *   PATCH  { name, country, terms: true }    finish a registration
 *   PUT    { password, locale }              set or change the password *
 *   DELETE ?locale=                          delete the account and erase what does not have to be kept *
 * * only shortly after signing in or confirming (see ./confirm)
 */
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const no = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

export async function PATCH(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  const body: any = await request.json().catch(() => null);
  const { details, problem } = readDetails(body || {});
  if (!details) return no(400, problem);
  updateCustomer(me.id, details);
  if (body.terms === true) completeCustomer(me, details);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function PUT(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  if (!isConfirmed(request)) return no(403, 'Confirm that it is you first.');
  const body: any = await request.json().catch(() => null);
  const problem = setCustomerPassword(request, me, String(body?.password || ''));
  if (problem) return no(400, problem);
  after(() => sendNotice(me.email, 'password', body?.locale));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const me = customerOf(request);
  if (!me) return no(401, 'Sign in again.');
  if (!isConfirmed(request)) return no(403, 'Confirm that it is you first.');
  const problem = deleteCustomer(me);
  if (problem) return no(409, problem);
  after(() => sendNotice(me.email, 'deleted', new URL(request.url).searchParams.get('locale')));
  return NextResponse.json({ ok: true }, { headers: { ...NO_STORE, 'Set-Cookie': SIGNED_OUT } });
}
