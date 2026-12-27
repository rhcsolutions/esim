// Which payment logos the store shows. No imports, so the tests can load it.
//
// The list follows the owner's Payment methods page in Stripe (read by
// payMethodsTick in store-settings.ts). A method is shown only for a currency it
// can be paid in, so nobody is promised one the payment page will not offer.
// Currencies per method: docs.stripe.com/payments/payment-methods/payment-method-support
// and each method's own page, read 2026-12-27. Methods for currencies the store
// does not have (won, real, rupee) are left out, and so is customer_balance,
// which needs a Stripe customer that this checkout does not make.

export interface PayMethod { id: string; name: string; logo: boolean }

const ANY = '*';
/** Stripe's name for it, the public name, its currencies; in the order shown. */
const METHODS: [string, string, string][] = [
  ['apple_pay', 'Apple Pay', ANY],
  ['google_pay', 'Google Pay', ANY],
  ['link', 'Link', ANY],
  ['revolut_pay', 'Revolut Pay', 'eur gbp huf dkk pln ron'],
  ['klarna', 'Klarna', 'aud cad chf czk dkk eur gbp nok pln ron sek usd'],
  ['amazon_pay', 'Amazon Pay', 'aud chf dkk eur gbp nok sek usd'],
  ['alipay', 'Alipay', 'aud cad chf eur gbp usd'],
  ['ideal', 'iDEAL', 'eur'],
  ['wero', 'Wero', 'eur'],
  ['bancontact', 'Bancontact', 'eur'],
  ['eps', 'EPS', 'eur'],
  ['blik', 'BLIK', 'pln'],
  ['p24', 'Przelewy24', 'eur pln'],
  ['twint', 'TWINT', 'chf'],
  ['bizum', 'Bizum', 'eur'],
  ['mb_way', 'MB WAY', 'eur'],
  ['multibanco', 'Multibanco', 'eur'],
  ['satispay', 'Satispay', 'eur'],
  ['mobilepay', 'MobilePay', 'dkk eur nok sek'],
  ['pay_by_bank', 'Pay by Bank', 'eur gbp'],
  ['sepa_debit', 'SEPA Direct Debit', 'eur'],
  ['bacs_debit', 'Bacs Direct Debit', 'gbp'],
  ['us_bank_account', 'ACH Direct Debit', 'usd'],
  ['acss_debit', 'Pre-authorized debit', 'cad usd'],
];
const CARDS: [string, string][] = [['visa', 'Visa'], ['mastercard', 'Mastercard'], ['amex', 'American Express'], ['discover', 'Discover'], ['diners', 'Diners Club'], ['jcb', 'JCB'], ['unionpay', 'UnionPay']];
/** Shown by name: there is no logo file for these. */
const NO_LOGO = ['link', 'acss_debit'];

/** What is switched on in Stripe's answer about the account's payment methods. */
export function methodsOn(answer: any): string[] {
  const all = Array.isArray(answer?.data) ? answer.data : [];
  const used = all.find((c: any) => c?.is_default && c?.active) || null;
  if (!used) return [];
  return Object.entries(used as Record<string, any>).filter(([, v]) => v?.available === true && v?.display_preference?.value === 'on').map(([k]) => k);
}

/** The logos for these currencies. `on`: Stripe's methods, or null while they were never read (then only what every account has). */
export function payLogos(on: string[] | null, ways: string[], currencies: string[]): PayMethod[] {
  const out: PayMethod[] = [];
  const add = (id: string, name: string) => { if (!out.some((m) => m.id === id)) out.push({ id, name, logo: !NO_LOGO.includes(id) }); };
  const stripe = ways.includes('stripe') ? on || ['card'] : [];
  if (stripe.includes('card')) for (const [id, name] of CARDS) add(id, name);
  else if (ways.includes('revolut')) for (const [id, name] of CARDS.slice(0, 2)) add(id, name);
  for (const [id, name, where] of METHODS) {
    const fits = where === ANY || currencies.some((c) => where.split(' ').includes(c));
    if ((stripe.includes(id) && fits) || (id === 'revolut_pay' && ways.includes('revolut'))) add(id, name);
  }
  return out;
}
