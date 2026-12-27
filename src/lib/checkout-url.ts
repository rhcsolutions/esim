const HOSTS = ['checkout.stripe.com', 'checkout.revolut.com', 'sandbox-checkout.revolut.com'];

/** The browser is only ever sent to a payment page of Stripe or Revolut, whatever an answer says. */
export function isPaymentPage(url: unknown): url is string {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && HOSTS.includes(u.host);
  } catch {
    return false;
  }
}

/** "Name, email" per line, also with a semicolon or tab, as pasted from a spreadsheet. */
export function parseWorkers(text: string): { name: string; email: string }[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const email = /[^\s,;<>]+@[^\s,;<>]+/.exec(l)?.[0] || '';
    return { name: l.replace(email, '').replace(/[,;<>\t]+/g, ' ').replace(/\s+/g, ' ').trim(), email };
  });
}

/** Where to go after signing in or registering: only this site's own store and account pages. */
export function safeNext(next: unknown, fallback = '/account'): string {
  return typeof next === 'string' && /^\/(?:(?:[a-z]{2}\/)?esim\/[a-z0-9-]{1,60}(?:\?plan=[0-9a-f-]{36})?|account(?:\/(?:orders|settings|plan\/[0-9a-f-]{36}))?(?:\?plan=[0-9a-f-]{36})?)?$/.test(next) ? next : fallback;
}
