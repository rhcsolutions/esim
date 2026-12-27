// What the owner is told: an alert for each order, and one report a day.
import { getSecret, setSecrets } from '@/lib/settings';
import { ACCESS_VARIANT, client, packagesOf, SANDBOX_VARIANT, supplierOf, type FirstyOrder } from './index';
import { accessStatus } from './access';
import { countsSince, listEvents, listOrders, paymentsSince } from './store';
import { EVENTS } from './alerts';
import { money } from './money';
import { alertOwner, ownerChannels, siteUrl } from './notify';

const SOURCE: Record<string, string> = { admin: 'ordered in the admin', gift: 'gift code', request: 'approved request', paid: 'paid in the store', company: 'company order' };

/** Tell the owner how an order went: placed, half placed, refused or unanswered. */
export async function announceOrder(order: FirstyOrder): Promise<void> {
  const who = order.customerName || order.customerRef;
  const from = supplierOf(order.esimVariant);
  const real = order.esimVariant !== SANDBOX_VARIANT;
  const needsCredit = /top-up|balance|payment/i.test(order.error);
  const subject =
    order.status === 'complete'
      ? `Ordered for ${who}`
      : order.status === 'esim_ordered'
        ? order.esimVariant === ACCESS_VARIANT ? `Ordered for ${who}: the eSIM is still being prepared` : `Ordered for ${who}, but the plan was not added`
        : order.status === 'failed'
          ? needsCredit
            ? `Order refused for ${who}: the ${from} balance needs a top-up`
            : `Order refused for ${who}`
          : `Order for ${who} got no answer from ${from}`;
  await alertOwner(subject, [
    `Customer: ${who}${order.customerEmail ? ` (${order.customerEmail})` : ''}`,
    `Plan: ${order.planName || order.planReference}`,
    `Type: ${real ? `real eSIM, paid from the ${from} balance` : 'sandbox eSIM, free, cannot be installed on a phone'}${order.mode === 'live' ? ' (Live)' : ' (Test)'}`,
    `How: ${SOURCE[order.source] || order.source}${order.createdBy ? `, by ${order.createdBy}` : ''}`,
    order.iccid ? `ICCID: ${order.iccid}` : '',
    order.error ? `${from} said: ${order.error}` : '',
    needsCredit ? `Add credit at ${from}, then order again.` : '',
    `Orders: ${siteUrl()}/admin`,
  ]);
}

// ------------------------------ Daily report ------------------------------

/** Firsty holds this much of the balance for each real eSIM in service (its FAQ, "How do I pay?"). */
const HELD_EUR_PER_ESIM = 3;

const n = (rows: { n: number }[], pick: (r: any) => boolean) => rows.filter(pick).reduce((sum, r) => sum + Number(r.n || 0), 0);

export async function dailyReport(now = new Date()): Promise<{ subject: string; lines: string[] }> {
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
  const c = countsSince(since);
  const mode = client().describe().mode === 'live' ? 'Live' : 'Test';
  const ev = (type: string) => n(c.events, (r) => r.type === type);
  const bySource = Object.entries(
    c.orders.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.source]: (acc[r.source] || 0) + Number(r.n) }), {}),
  ).map(([source, count]) => `${SOURCE[source] || source} ${count}`);
  const ordered = n(c.orders, () => true);
  const refused = n(c.orders, (r) => r.status === 'failed');

  const lines: string[] = [
    'Last 24 hours',
    `- Orders: ${ordered}${bySource.length ? ` (${bySource.join(', ')})` : ''}${refused ? `, refused ${refused}` : ''}`,
    `- Installed on a phone: ${ev('esim.installed')}`,
    `- Active on a network: ${ev('esim.lifecycle.activated')}`,
    `- Plans started: ${ev('package.activated')}, used up or slowed: ${ev('package.exhausted') + ev('package.throttled')}, ended: ${ev('package.ended')}`,
    `- Cancelled: ${ev('esim.lifecycle.terminated')}`,
    '',
    'All orders from this site',
    `- eSIMs ordered: ${c.totals.withEsim}, installed: ${c.totals.installed}, active: ${c.totals.activated}, cancelled: ${c.totals.terminated}`,
  ];

  // Card payments on the public page.
  const pay = paymentsSince(since);
  if (pay.length) {
    lines.push('', 'Card payments, last 24 hours');
    for (const p of pay) {
      lines.push(`- ${p.currency.toUpperCase()}: ${p.count} paid, ${money(p.paid, p.currency)}${p.refunds ? `; ${p.refunds} refunded, ${money(p.refunded, p.currency)}` : ''}`);
    }
    const waiting = pay.reduce((sum, p) => sum + p.waiting, 0);
    if (waiting) lines.push(`- PAID WITHOUT AN eSIM: ${waiting}. Open the eSIMs page and press “Order the eSIM”, or refund in Stripe.`);
  }

  // Real eSIMs still in service, and what their plans have left. Read from Firsty; capped.
  const inService = listOrders(500).filter((o) => o.esimReference && !o.terminatedAt && o.esimVariant !== SANDBOX_VARIANT && o.mode === client().describe().mode);
  const atFirsty = inService.filter((o) => o.esimVariant !== ACCESS_VARIANT).length;
  if (inService.length) {
    lines.push(`- Real eSIMs in service: ${inService.length}.${atFirsty ? ` Firsty holds about €${atFirsty * HELD_EUR_PER_ESIM} of the balance for ${atFirsty} of them (€${HELD_EUR_PER_ESIM} each, an estimate).` : ''}`);
    const usage: string[] = [];
    for (const o of inService.slice(0, 25)) {
      try {
        for (const p of await packagesOf(o)) {
          usage.push(`- ${o.customerName || o.customerRef}: ${[o.planName, p.status, p.total && `${p.remaining || p.total} of ${p.total} left`, p.expiresAt && `until ${p.expiresAt.slice(0, 10)}`].filter(Boolean).join(', ')}`);
        }
      } catch {
        usage.push(`- ${o.customerName || o.customerRef}: ${supplierOf(o.esimVariant)} did not answer for this eSIM`);
      }
    }
    if (usage.length) lines.push('', 'Plans in service', ...usage);
    if (inService.length > 25) lines.push(`- and ${inService.length - 25} more`);
  }

  const access = await accessStatus(true);
  if (access) lines.push('', access.error ? `eSIM Access: ${access.error}` : `eSIM Access balance: $${(access.balance / 100).toFixed(2)}${access.balance < 2000 ? '. That is low: orders are refused when it runs out' : ''}`);

  const last = listEvents(1)[0];
  lines.push(
    '',
    getSecret('FIRSTY_WEBHOOK_SECRET')
      ? `Alerts from Firsty: on${last ? `, last event ${last.receivedAt.slice(0, 16).replace('T', ' ')} UTC (${EVENTS[last.type]?.label || last.type})` : ', no event received yet'}`
      : 'Alerts from Firsty: off. Turn them on at the top of the eSIMs page; installs and cancellations are not counted until then.',
    `Firsty’s own invoice and balance are in its partner area: the site cannot read them.`,
    `Orders: ${siteUrl()}/admin`,
  );
  return { subject: `Daily report (${mode}), ${now.toISOString().slice(0, 10)}`, lines };
}

/** Send the daily report to the owner. */
export async function sendDailyReport(): Promise<{ delivered: boolean }> {
  const r = await dailyReport();
  return alertOwner(r.subject, r.lines);
}

const SENT_KEY = 'REPORT_LAST_SENT';
/** Local time of day the report goes out. */
const REPORT_HOUR = 8;
const REPORT_MINUTE = 10;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Called every minute by the app itself (src/instrumentation.ts): sends the
 * report once a day, at or after 08:10 server time. The day it was last sent
 * is a setting, so a restart never sends it twice.
 */
export async function dailyReportTick(now = new Date()): Promise<'sent' | 'not due' | 'already sent' | 'nobody to tell'> {
  if (now.getHours() * 60 + now.getMinutes() < REPORT_HOUR * 60 + REPORT_MINUTE) return 'not due';
  const today = localDay(now);
  if (getSecret(SENT_KEY) === today) return 'already sent';
  const to = ownerChannels();
  if (!to.email && !to.telegram) return 'nobody to tell'; // not set up yet: try again next minute
  setSecrets({ [SENT_KEY]: today }); // claimed first: a slow send must not start a second one
  const r = await sendDailyReport();
  return r.delivered ? 'sent' : 'nobody to tell';
}
