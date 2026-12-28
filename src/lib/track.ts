// What the browser may tell Google Analytics. Before the visitor agrees that is
// only that a store page was opened, without cookies (components/GoogleTag.tsx);
// events are sent after a yes.
declare global { interface Window { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } }

/** The pages that may be counted: the store, sign-in and registration. Never a page whose address is a secret or says who someone is. */
export const countable = (path: string, query = ''): boolean =>
  /^\/([a-z]{2})?$|^(\/[a-z]{2})?\/esim\/[^/]+$|^\/account\/(login|register)$/.test(path) && !new URLSearchParams(query).has('code');

/** The address as Google gets it: without anything but the marks of a campaign. */
export function countedAddress(origin: string, path: string, query: string): string {
  const kept = [...new URLSearchParams(query)].filter(([k]) => /^(utm_[a-z_]+|gclid)$/.test(k));
  return `${origin}${path}${kept.length ? `?${new URLSearchParams(kept)}` : ''}`;
}

/** The first lines of Google's tag, for the page itself. The address is cut as in
 * countedAddress(), and with `set`: Google does not heed a page_location given with `config`. The refusals must come before anything else. */
export function tagStart(id: string, agreed: boolean): string {
  const consent = { analytics_storage: agreed ? 'granted' : 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  return `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('consent','default',${JSON.stringify(consent)});gtag('set','ads_data_redaction',true);gtag('set',{page_location:location.origin+location.pathname+(kept=>kept?'?'+kept:'')(String(new URLSearchParams([...new URLSearchParams(location.search)].filter(([k])=>/^(utm_[a-z_]+|gclid)$/.test(k)))))});gtag('js',new Date());
gtag('config',${JSON.stringify(id).replace(/</g, '\\u003c')},{allow_google_signals:false,allow_ad_personalization_signals:false});`;
}

export function track(event: string, details: Record<string, unknown> = {}): void {
  if (typeof window !== 'undefined' && /(?:^|; )esim_consent=yes/.test(document.cookie)) window.gtag?.('event', event, details);
}
