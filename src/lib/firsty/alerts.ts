// Firsty tells the site what happens to each eSIM (installed, live on a
// network, plan used up, cancelled) by webhook. This file registers the site
// for those events, checks and stores each delivery, and words the alert.
import { getSecret, setSecrets, deleteSecret } from '@/lib/settings';
import { client, describeError } from './index';
import { ACCESS_VARIANT, readAccessDelivery } from './esimaccess';
import { verifyDelivery } from './signature';
import { findOrderByEsim, listEvents, recordEvent, updateOrder, type FirstyEvent, type FirstyOrder } from './store';
import { alertOwner, siteUrl } from './notify';

/** Path of the receiver on this site. Firsty must be given the full public URL. */
export const WEBHOOK_PATH = '/api/firsty/webhook';

const SECRET_KEY = 'FIRSTY_WEBHOOK_SECRET';
const REF_KEY = 'FIRSTY_WEBHOOK_REF';
const MODE_KEY = 'FIRSTY_WEBHOOK_MODE';

/**
 * The events the site handles, in plain words. `alert` events go to the owner;
 * the others are only kept in the history. `package.usage` (every megabyte) is
 * deliberately not subscribed to.
 */
export const EVENTS: Record<string, { label: string; alert: boolean }> = {
  'esim.assigned': { label: 'eSIM ready to install', alert: false },
  'esim.downloaded': { label: 'eSIM downloaded to a phone', alert: false },
  'esim.installed': { label: 'eSIM installed on a phone', alert: true },
  'esim.enabled': { label: 'eSIM switched on in the phone', alert: true },
  'esim.disabled': { label: 'eSIM switched off in the phone', alert: true },
  'esim.deleted': { label: 'eSIM deleted from the phone', alert: true },
  'esim.faulted': { label: 'eSIM install failed', alert: true },
  'esim.lifecycle.activated': { label: 'eSIM active on the network', alert: true },
  'esim.lifecycle.suspended': { label: 'eSIM suspended', alert: true },
  'esim.lifecycle.terminated': { label: 'eSIM cancelled (terminated)', alert: true },
  'package.created': { label: 'Plan added to an eSIM', alert: false },
  'package.activated': { label: 'Plan started', alert: true },
  'package.usage.threshold': { label: 'Plan partly used', alert: true },
  'package.throttled': { label: 'Plan allowance used, speed reduced', alert: true },
  'package.exhausted': { label: 'Plan used up', alert: true },
  'package.renewed': { label: 'Plan renewed', alert: true },
  'package.ended': { label: 'Plan ended', alert: true },
};

/** Shares of a plan's allowance at which the owner is told. */
const THRESHOLDS = [50, 80, 95];

const text = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');

// ------------------------------ Receiving --------------------------------

export interface Delivery {
  /** HTTP status to answer Firsty with. */
  status: 200 | 400 | 401 | 503;
  /** The stored event, when this delivery is new. Null for a repeat or a refused one. */
  event: FirstyEvent | null;
  order: FirstyOrder | null;
}

/**
 * Check one delivery and store it. Fast: no network calls. The alert is sent
 * afterwards (announce), once the answer has gone back to Firsty.
 */
export function receiveDelivery(header: (name: string) => string | null, rawBody: string): Delivery {
  const secret = getSecret(SECRET_KEY);
  // Not set up: 503 makes Firsty retry later instead of dropping the event.
  if (!secret) return { status: 503, event: null, order: null };
  if (!verifyDelivery(header, rawBody, secret)) return { status: 401, event: null, order: null };

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { status: 400, event: null, order: null };
  }
  const type = text(body?.type, 80);
  const data = body?.data && typeof body.data === 'object' ? body.data : {};
  const webhookId = text(header('webhook-id'), 120);
  if (!type || !webhookId) return { status: 400, event: null, order: null };

  const esimReference = text(data.esimReference, 40);
  const order = findOrderByEsim(esimReference);
  const event: Omit<FirstyEvent, 'receivedAt'> = {
    webhookId,
    type,
    eventAt: text(body?.timestamp, 40),
    profileReference: text(data.profileReference, 40),
    esimReference,
    packageReference: text(data.packageReference, 60),
    orderId: order?.id || '',
    payload: data,
  };
  // The same event can arrive twice: only the first one is acted on.
  if (!recordEvent(event)) return { status: 200, event: null, order };
  noteOnOrder(order, type, event.eventAt);
  return { status: 200, event: { ...event, receivedAt: new Date().toISOString() }, order };
}

/** A delivery from eSIM Access: stored and noted like Firsty's. Null when there is nothing to tell. */
export function receiveAccessDelivery(rawBody: string): { event: FirstyEvent; order: FirstyOrder } | null {
  let read: ReturnType<typeof readAccessDelivery> = null;
  try {
    read = readAccessDelivery(JSON.parse(rawBody));
  } catch {
    /* not JSON: nothing to read */
  }
  const order = read ? findOrderByEsim(read.esimReference) : null;
  if (!read || !order || order.esimVariant !== ACCESS_VARIANT) return null;
  const event = { ...read, profileReference: order.profileReference, packageReference: '', orderId: order.id };
  if (!recordEvent(event)) return null;
  noteOnOrder(order, read.type, read.eventAt);
  return { event: { ...event, receivedAt: new Date().toISOString() }, order };
}

function noteOnOrder(order: FirstyOrder | null, type: string, eventAt: string): void {
  if (order) {
    const at = eventAt || new Date().toISOString();
    if ((type === 'esim.installed' || type === 'esim.enabled') && !order.installedAt) updateOrder(order.id, { installedAt: at });
    if (type === 'esim.lifecycle.activated' && !order.activatedAt) updateOrder(order.id, { activatedAt: at });
    if (type === 'esim.lifecycle.terminated' && !order.terminatedAt) updateOrder(order.id, { terminatedAt: at });
  }
}

/** The owner's alert for one event: a subject and the lines under it. */
export function wordEvent(event: FirstyEvent, order: FirstyOrder | null): { subject: string; lines: string[]; alert: boolean } {
  const known = EVENTS[event.type];
  const d = event.payload as Record<string, unknown>;
  let label = known?.label || event.type;
  if (event.type === 'package.usage.threshold' && typeof d.percentageUsed === 'number') label = `Plan ${d.percentageUsed}% used`;

  const who = order ? order.customerName || order.customerRef : '';
  const amount = (v: unknown) => (typeof v === 'number' ? `${v} ${text(d.unit, 10) || ''}`.trim() : '');
  const lines = [
    who ? `Customer: ${who}${order?.customerEmail ? ` (${order.customerEmail})` : ''}` : 'Customer: not ordered from this site',
    order?.planName ? `Plan: ${order.planName}` : text(d.planReference) ? `Plan: ${text(d.planReference)}` : '',
    typeof d.usedAmount === 'number' ? `Used: ${amount(d.usedAmount)}${typeof d.remainingAmount === 'number' ? `, left: ${amount(d.remainingAmount)}` : ''}` : '',
    text(d.iccid) || order?.iccid ? `ICCID: ${text(d.iccid) || order?.iccid}` : '',
    event.packageReference ? `Package: ${event.packageReference}` : '',
    event.eventAt ? `When: ${event.eventAt.replace('T', ' ').replace(/\.\d+Z$/, 'Z')}` : '',
    order ? `Orders: ${siteUrl()}/admin` : '',
  ];
  return { subject: who ? `${label}: ${who}` : label, lines, alert: known ? known.alert : true };
}

/** Send the owner's alert for a stored event. Call after answering Firsty. */
export async function announce(event: FirstyEvent, order: FirstyOrder | null): Promise<void> {
  const w = wordEvent(event, order);
  if (w.alert) await alertOwner(w.subject, w.lines);
}

// ------------------------------- Setting up -------------------------------

export interface AlertsStatus {
  /** A signing secret is stored, so deliveries can be checked. */
  ready: boolean;
  /** The environment the endpoint was registered in. */
  registeredMode: string;
  mode: string;
  url: string;
  lastEventAt: string;
  events: { receivedAt: string; type: string; label: string; customer: string; orderId: string }[];
}

export function alertsStatus(): AlertsStatus {
  const events = listEvents(30);
  const names = new Map<string, string>();
  return {
    ready: !!getSecret(SECRET_KEY),
    registeredMode: getSecret(MODE_KEY),
    mode: client().describe().mode,
    url: `${siteUrl()}${WEBHOOK_PATH}`,
    lastEventAt: events[0]?.receivedAt || '',
    events: events.map((e) => {
      const d = e.payload as Record<string, unknown>;
      let customer = names.get(e.esimReference);
      if (customer === undefined) {
        const o = findOrderByEsim(e.esimReference);
        customer = o ? o.customerName || o.customerRef : '';
        names.set(e.esimReference, customer);
      }
      const label = e.type === 'package.usage.threshold' && typeof d.percentageUsed === 'number' ? `Plan ${d.percentageUsed}% used` : EVENTS[e.type]?.label || e.type;
      return { receivedAt: e.receivedAt, type: e.type, label, customer, orderId: e.orderId };
    }),
  };
}

/**
 * Register this site with Firsty for the events above, and keep the signing
 * secret (Firsty shows it once). An endpoint that already points here is
 * updated and given a new secret, so nothing is registered twice.
 */
export async function enableAlerts(): Promise<{ ok: boolean; error: string; eventTypes: string[] }> {
  const url = `${siteUrl()}${WEBHOOK_PATH}`;
  if (!/^https:\/\//.test(url)) return { ok: false, error: 'The site needs a public https address before Firsty can reach it.', eventTypes: [] };
  try {
    const c = client();
    const offered: any = await c.request('GET', '/catalog/webhook-event-types');
    const available = new Set<string>((Array.isArray(offered?.data) ? offered.data : []).map((e: any) => String(e?.eventType || '')));
    const eventTypes = Object.keys(EVENTS).filter((t) => available.has(t));
    if (eventTypes.length === 0) return { ok: false, error: 'Firsty lists none of the events this site handles.', eventTypes: [] };
    const configuration = available.has('package.usage.threshold') ? { 'package.usage.threshold': { thresholdPercents: THRESHOLDS } } : undefined;
    const body = { url, eventTypes, ...(configuration ? { configuration } : {}), description: 'esim.heimman.com alerts' };

    const listed: any = await c.request('GET', '/management/webhooks', { query: { limit: 100 } });
    const mine = (Array.isArray(listed?.data) ? listed.data : []).find((w: any) => String(w?.url || '') === url);

    let reference = '';
    let secret = '';
    if (mine?.webhookEndpointReference) {
      reference = String(mine.webhookEndpointReference);
      await c.request('PATCH', `/management/webhooks/${reference}`, { body: { ...body, active: true } });
      const rotated: any = await c.request('POST', `/management/webhooks/${reference}/rotate-secret`);
      secret = String(rotated?.data?.signingSecret || '');
    } else {
      const created: any = await c.request('POST', '/management/webhooks', { body });
      reference = String(created?.data?.webhookEndpointReference || '');
      secret = String(created?.data?.signingSecret || '');
    }
    if (!secret) return { ok: false, error: 'Firsty answered without a signing secret. Nothing was saved.', eventTypes: [] };
    setSecrets({ [SECRET_KEY]: secret, [REF_KEY]: reference, [MODE_KEY]: c.describe().mode });
    return { ok: true, error: '', eventTypes };
  } catch (e) {
    return { ok: false, error: describeError(e).error, eventTypes: [] };
  }
}

/** Remove the endpoint at Firsty and forget its secret. */
export async function disableAlerts(): Promise<{ ok: boolean; error: string }> {
  const reference = getSecret(REF_KEY);
  try {
    if (reference && getSecret(MODE_KEY) === client().describe().mode) {
      await client().request('DELETE', `/management/webhooks/${reference}`);
    }
  } catch (e) {
    const info = describeError(e);
    // Already gone at Firsty: still forget it here.
    if (!/not.?found|404/i.test(`${info.code} ${info.error}`)) return { ok: false, error: info.error };
  }
  for (const k of [SECRET_KEY, REF_KEY, MODE_KEY]) deleteSecret(k);
  return { ok: true, error: '' };
}
