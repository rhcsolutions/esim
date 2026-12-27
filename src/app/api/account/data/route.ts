import { customerOf, devicesOf } from '@/lib/customers';
import { esimsOfEmail, paymentsOfEmail, registrationsOfEmail } from '@/lib/firsty/store';

/** GET: a copy of everything kept about the signed-in customer, as a file (GDPR, articles 15 and 20). */
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const me = customerOf(request);
  if (!me) return Response.json({ ok: false, message: 'Sign in again.' }, { status: 401 });
  const { id: _id, ...account } = me;
  const copy = {
    madeAt: new Date().toISOString(),
    account,
    devices: (await devicesOf(me.id)).map((d) => ({ name: d.name, lastUsed: new Date(d.seenAt).toISOString() })),
    esims: esimsOfEmail(me.email, 10_000).map((o) => ({ orderedAt: o.createdAt, name: o.customerName, email: o.customerEmail, plan: o.planName, destination: o.destination, iccid: o.iccid, status: o.status, emailedAt: o.emailedAt, installedAt: o.installedAt, activatedAt: o.activatedAt, endedAt: o.terminatedAt, cancellation: o.cancelState, cancellationAt: o.cancelAt })),
    // What a company paid for its workers is listed without the price, as on the orders page.
    payments: paymentsOfEmail(me.email, 10_000).map((p) => ({ at: p.paidAt || p.createdAt, name: p.name, email: p.email, plan: p.planName, ...(p.byCompany ? { paidByCompany: true } : { amount: p.amount / 100, currency: p.currency.toUpperCase(), through: p.provider }), status: p.status, refundedAt: p.refundedAt, agreedAt: p.agreedAt, ipAddress: p.ip })),
    requests: registrationsOfEmail(me.email).map((r) => ({ at: r.createdAt, kind: r.kind, name: r.name, email: r.email, giftCode: r.giftCode, destination: r.destination, message: r.message, status: r.status, ipAddress: r.ip })),
  };
  return new Response(JSON.stringify(copy, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="my-esim-data.json"', 'Cache-Control': 'no-store' } });
}
