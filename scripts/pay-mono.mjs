// Draws the footer's one-colour payment logos (public/pay-mono) from the coloured
// ones (public/pay). Run it after adding or replacing a logo: node scripts/pay-mono.mjs
//
// A logo keeps its own shapes. A filter turns brightness into transparency, so
// the card behind the mark disappears and the mark takes the site's blue.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('../public/pay/', import.meta.url);
const COLOUR = [0x1c, 0xc0, 0xff].map((c) => +(c / 255).toFixed(4)); // --rh-pri
/** Brightness (0 to 1) that is fully transparent, and the one that is fully drawn. Default: dark marks on a white card. */
const RANGE = {
  amex: [0.42, 0.95], bizum: [1, 0.7], bancontact: [0.98, 0.6], blik: [0.58, 0.92], google_pay: [0.98, 0.55], mobilepay: [0.98, 0.6], p24: [0.98, 0.65], sepa_debit: [0.98, 0.65], diners: [1, 0.6], klarna: [0.72, 0.1], mastercard: [0.14, 0.8],
  pay_by_bank: [0.2, 0.85], satispay: [0.4, 0.95], twint: [0.05, 0.9], unionpay: [0.5, 0.95], us_bank_account: [0.86, 0.15], visa: [0.22, 0.95], wero: [0.92, 0.15],
};
/** How much red, green and blue count as brightness. Mastercard's red circle would vanish with the usual share. */
const SHARE = { mastercard: [0.5, 0.5, 0] };

mkdirSync(new URL('../pay-mono/', DIR), { recursive: true });
for (const file of readdirSync(DIR).filter((f) => f.endsWith('.svg'))) {
  const svg = readFileSync(new URL(file, DIR), 'utf8');
  const [none, full] = RANGE[file.slice(0, -4)] || [0.98, 0.3];
  const k = 1 / (full - none);
  const share = SHARE[file.slice(0, -4)] || [0.2126, 0.7152, 0.0722];
  const alpha = [...share.map((n) => n * k), 0, -none * k].map((n) => +n.toFixed(4)).join(' ');
  const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(/[\s,]+/).map(Number);
  const edge = w * 0.05; // the card's own outline and rounded corners are cut off
  const box = `x="${x + edge}" y="${y + edge}" width="${w - 2 * edge}" height="${h - 2 * edge}"`;
  const [r, g, b] = COLOUR;
  const head = `<filter id="mono" filterUnits="userSpaceOnUse" ${box} color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} ${alpha}"/></filter>`;
  const open = svg.match(/<svg[^>]*>/)[0];
  const at = svg.indexOf(open) + open.length;
  const end = svg.lastIndexOf('</svg>');
  writeFileSync(new URL(`../pay-mono/${file}`, DIR), `${svg.slice(svg.indexOf(open), at)}${head}<g filter="url(#mono)">${svg.slice(at, end)}</g></svg>\n`);
}
