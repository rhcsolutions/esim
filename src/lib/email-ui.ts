// Email building blocks that render the same in Outlook (Word engine), Gmail and
// Apple Mail: table layout, bgcolor attributes, no div padding, no border-radius
// dependence, light theme (a dark theme falls apart where backgrounds are
// stripped). Every block returns a <tr> for the 600px content table in shell().
import { BRAND } from './brand';
import { publicUrl } from './settings';

export const E = {
  page: '#F2F4F8', card: '#FFFFFF', ink: '#0B1024', text: '#3A4459', muted: '#6B7488', line: '#E3E7EF',
  soft: '#F6F8FB', accent: '#0A8F63', accentBg: '#0E9F6E', pass: '#0A8F63', warn: '#A86500', fail: '#C62D3B',
  font: "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
  mono: "Consolas,'SFMono-Regular',Menlo,monospace",
} as const;

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const td = (inner: string, style = '', attrs = '') => `<tr><td ${attrs} style="padding:0 32px;font-family:${E.font};${style}">${inner}</td></tr>`;

/** Whole email: page background, white 600px card, brand header, footer note. */
export function shell(body: string, { preheader = '', footer = '', lang = 'en', rtl = false }: { preheader?: string; footer?: string; lang?: string; rtl?: boolean } = {}): string {
  const site = publicUrl();
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${BRAND}</title></head>
<body style="margin:0;padding:0;background:${E.page};" bgcolor="${E.page}">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all;">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${E.page}" style="background:${E.page};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation"${rtl ? ' dir="rtl"' : ''} width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${E.card}" style="width:100%;max-width:600px;background:${E.card};border:1px solid ${E.line};border-radius:12px;">
<tr><td style="padding:22px 32px 18px;border-bottom:1px solid ${E.line};font-family:${E.font};"><a href="${site}" style="text-decoration:none;"><img src="${site}/esim-icon.png" width="32" height="32" alt="" style="display:inline-block;vertical-align:middle;border:0;width:32px;height:32px;"><span dir="ltr" style="display:inline-block;vertical-align:middle;padding:0 10px;font-size:18px;font-weight:700;color:${E.ink};">${BRAND}</span></a></td></tr>
${body}
<tr><td style="height:26px;font-size:0;line-height:0;">&nbsp;</td></tr>
${footer ? `<tr><td style="border-top:1px solid ${E.line};padding:18px 32px 22px;font-family:${E.font};font-size:12px;line-height:18px;color:${E.muted};">${footer}</td></tr>` : ''}
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;"><tr><td align="center" style="padding:14px 12px;font-family:${E.font};font-size:12px;color:${E.muted};">${BRAND} · <a href="${site}" style="color:${E.muted};">${new URL(site).host}</a></td></tr></table>
</td></tr></table></body></html>`;
}

export const space = (h = 16) => `<tr><td style="height:${h}px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
export const h1 = (t: string) => td(esc(t), `padding-top:18px;font-size:24px;line-height:31px;font-weight:700;color:${E.ink};`);
export const h2 = (t: string) => td(esc(t), `padding-top:26px;padding-bottom:4px;font-size:17px;line-height:24px;font-weight:700;color:${E.ink};`);
export const p = (html: string, style = '') => td(html, `padding-top:12px;font-size:15px;line-height:23px;color:${E.text};${style}`);
export const small = (html: string) => td(html, `padding-top:8px;font-size:12px;line-height:18px;color:${E.muted};`);

/** Bulletproof button (table cell with bgcolor, works in Outlook). */
export function button(label: string, href: string, { ghost = false, align = 'left', icon }: { ghost?: boolean; align?: 'left' | 'center'; icon?: 'apple' | 'google' } = {}): string {
  const bg = ghost ? E.card : E.accentBg;
  const color = ghost ? E.accent : '#FFFFFF';
  return td(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}"${align === 'center' ? ' style="margin:0 auto;"' : ''}><tr>
<td bgcolor="${bg}" style="background:${bg};border:2px solid ${E.accentBg};border-radius:8px;padding:12px 26px;mso-padding-alt:12px 26px;font-family:${E.font};font-size:15px;font-weight:700;line-height:20px;">
<a href="${esc(href)}" style="color:${color};text-decoration:none;display:inline-block;">${icon ? `<img src="${publicUrl()}/mail-${icon}.png" width="18" height="18" alt="" style="display:inline-block;vertical-align:-3px;border:0;width:18px;height:18px;">&nbsp;&nbsp;` : ''}${esc(label)}</a>
</td></tr></table>`, `padding-top:18px;`, align === 'center' ? 'align="center"' : '');
}

/** Soft panel (grade box, offers, service groups). Inner html is free-form. */
export const panel = (html: string) => td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${E.soft}" style="background:${E.soft};border:1px solid ${E.line};border-radius:10px;"><tr><td style="padding:16px 18px;font-family:${E.font};">${html}</td></tr></table>`, 'padding-top:12px;');

export const link = (label: string, href: string) => `<a href="${esc(href)}" style="color:${E.accent};font-weight:600;text-decoration:none;">${esc(label)}</a>`;
