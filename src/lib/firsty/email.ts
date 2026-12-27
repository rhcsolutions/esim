// The email a customer gets with their eSIM: install buttons for iPhone and
// Android, a link to their install page (QR code and manual values), the QR
// code attached as a picture, and the steps. Light, table-based layout from
// the site's email kit.
import QRCode from 'qrcode';
import { shell, h1, h2, p, small, button, panel, link, esc, E } from '@/lib/email-ui';
import { getHandover, InputError, type Handover } from './index';
import { ensureInstallToken, getOrder, updateOrder, type FirstyOrder, type Purchase } from './store';
import { money } from './money';
import { sendCustomerEmail, siteUrl } from './notify';

export function installUrl(token: string): string {
  return `${siteUrl()}/i/${token}`;
}

function installHtml(h: Handover, pageUrl: string): string {
  const first = (h.order.customerName || '').trim().split(/\s+/)[0] || '';
  const plan = h.order.planName || h.order.planReference;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:3px 12px 3px 0;font-size:13px;color:${E.muted};white-space:nowrap;vertical-align:top;">${esc(label)}</td><td style="padding:3px 0;font-size:14px;color:${E.ink};word-break:break-all;">${esc(value)}</td></tr>`;
  const mono = (v: string) => `<span style="font-family:${E.mono};font-size:13px;color:${E.ink};word-break:break-all;">${esc(v)}</span>`;

  const body = [
    h1('Your eSIM is ready'),
    p(`${first ? `Hi ${esc(first)}, ` : ''}here is your eSIM. Install it before you travel, while you still have Wi-Fi or mobile data.`),
    h.sandbox ? panel(`<span style="font-size:14px;color:${E.warn};font-weight:700;">Test eSIM.</span> <span style="font-size:14px;color:${E.text};">This is a sandbox eSIM for testing. It cannot be installed on a phone and gives no data.</span>`) : '',
    panel(`<table role="presentation" cellpadding="0" cellspacing="0" border="0">${row('Plan', plan)}${h.iccid ? row('eSIM number (ICCID)', h.iccid) : ''}</table>`),

    h2('Install on this phone'),
    p('Open this email on the phone that will use the eSIM, then tap the button for your phone.'),
    button('Install on iPhone', h.iosLink),
    button('Install on Android', h.androidLink, { ghost: true }),
    small('iPhone needs iOS 17.4 or later for the button. On an older iPhone, use the QR code or the manual details below.'),

    h2('Or scan the QR code'),
    p(`The QR code is attached to this email as a picture, and it is on your private install page. Show it on another screen and scan it with the phone's camera.`),
    button('Open my install page', pageUrl, { ghost: true }),

    h2('Manual install'),
    p('In the phone’s settings choose to add an eSIM, then “enter details manually”:'),
    panel(`<div style="font-size:13px;color:${E.muted};">SM-DP+ address</div><div style="padding-bottom:10px;">${mono(h.smdpAddress)}</div><div style="font-size:13px;color:${E.muted};">Activation code</div><div>${mono(h.matchingId)}</div>`),

    h2('After installing'),
    p('1. Keep the eSIM switched off until you arrive, unless your plan already covers where you are.<br>2. On arrival, switch the eSIM on and allow <strong>data roaming</strong> for it.<br>3. Choose it as the line for mobile data.'),
    p(`All your eSIMs and the data left on them: ${link('open my account', `${siteUrl()}/account`)}. Sign in with this email address.`),
    p(`Keep this email: it installs the eSIM, so do not forward it. Questions? Reply to this email or ${link('contact us', 'https://rhcsolutions.com/contact')}.`),
  ].join('');

  return shell(body, {
    preheader: `Your eSIM is ready to install: ${plan}`,
    footer: 'You are receiving this email because an eSIM was ordered for this address at RHC Solutions.',
  });
}

/** The install email as HTML, for the admin's preview. Nothing is sent. */
export async function previewInstallEmail(orderId: string): Promise<string> {
  const h = await getHandover(orderId);
  if (!h.activationCode) throw new InputError('Firsty has no activation code for this eSIM yet. Try again in a minute.');
  return installHtml(h, installUrl(ensureInstallToken(orderId)));
}

/** Email the customer everything needed to install their eSIM. Reads the eSIM from Firsty now. */
export async function sendInstallEmail(orderId: string, toOverride = ''): Promise<{ ok: boolean; error: string; to: string }> {
  const order = getOrder(orderId);
  if (!order) throw new InputError('Order not found.');
  const to = (toOverride || order.customerEmail).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new InputError(to ? 'That email address does not look right.' : 'This order has no customer email address.');

  const h = await getHandover(orderId);
  if (!h.activationCode) throw new InputError('Firsty has no activation code for this eSIM yet. Try again in a minute.');

  const token = ensureInstallToken(orderId);
  const qr = await QRCode.toBuffer(h.activationCode, { margin: 2, width: 480, errorCorrectionLevel: 'M' });
  const sent = await sendCustomerEmail({
    to,
    name: order.customerName,
    subject: 'Your eSIM is ready to install',
    html: installHtml(h, installUrl(token)),
    attachments: [{ name: 'esim-qr-code.png', content: qr }],
  });
  if (sent.ok) updateOrder(orderId, { emailedAt: new Date().toISOString() });
  return { ...sent, to };
}

const account = () => link('open my account', `${siteUrl()}/account`);
const note = (order: FirstyOrder, subject: string, parts: string[]) =>
  sendCustomerEmail({ to: order.customerEmail, name: order.customerName, subject, html: shell([h1(subject), ...parts.map((x) => p(x)), p(`Questions? Reply to this email or ${link('contact us', 'https://rhcsolutions.com/contact')}.`)].join(''), { preheader: subject, footer: 'You are receiving this email because of an eSIM ordered for this address at RHC Solutions.' }) });

/** A plan was added to an eSIM the customer already has. */
export const sendPlanAddedEmail = (order: FirstyOrder, x: Purchase) =>
  note(order, 'Your plan was added', [`<strong>${esc(x.planName)}</strong> is now on the eSIM you already have. There is nothing to install again.`, `Paid: ${esc(money(x.amount, x.currency))}. See the data left: ${account()}.`]);

/** The answer to a request to cancel. */
export const sendCancelAnswer = (order: FirstyOrder, accepted: boolean) =>
  accepted
    ? note(order, 'Your eSIM is cancelled', [`We cancelled <strong>${esc(order.planName)}</strong> and sent the money back the way you paid. Your bank may take a few days to show it.`, 'The eSIM can no longer be installed.'])
    : note(order, 'Your eSIM was not cancelled', [`We could not cancel <strong>${esc(order.planName)}</strong>, so it stays yours and keeps working: ${account()}.`]);
