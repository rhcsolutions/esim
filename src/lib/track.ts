// What the browser may tell Google Analytics. Nothing is sent before the
// visitor agrees: window.gtag exists only then (see components/Analytics.tsx).
declare global { interface Window { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } }

/** The pages that may be counted: the store, sign-in and registration. Never a page whose address is a secret or says who someone is. */
export const countable = (path: string, query = ''): boolean =>
  /^\/([a-z]{2})?$|^(\/[a-z]{2})?\/esim\/[^/]+$|^\/account\/(login|register)$/.test(path) && !new URLSearchParams(query).has('code');

/** The address as Google gets it: without anything but the marks of a campaign. */
export function countedAddress(origin: string, path: string, query: string): string {
  const kept = [...new URLSearchParams(query)].filter(([k]) => /^(utm_[a-z_]+|gclid)$/.test(k));
  return `${origin}${path}${kept.length ? `?${new URLSearchParams(kept)}` : ''}`;
}

export function track(event: string, details: Record<string, unknown> = {}): void {
  if (typeof window !== 'undefined') window.gtag?.('event', event, details);
}
