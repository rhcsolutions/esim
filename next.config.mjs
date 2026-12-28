// Headers for every answer. `google`: on the pages that may be counted
// (countable() in src/lib/track.ts), so Analytics and Tag Manager can run there
// (without cookies until the visitor agrees). Everywhere else the browser refuses them.
const GOOGLE = 'https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com';
const policy = (google = '') => [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.stripe.com",
  `img-src 'self' data:${google}`,
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // Next's own inline bootstrap needs 'unsafe-inline'; the form's bot check is the only other outside script.
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${google && ' https://*.googletagmanager.com'}`,
  "frame-src https://challenges.cloudflare.com",
  `connect-src 'self' https://challenges.cloudflare.com${google}`,
  'upgrade-insecure-requests',
].join('; ');

const LANG = '/:lang(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be|tr|sr|bs|mk|sq|is)';
/** @type {import('next').NextConfig} */
const nextConfig = {
  // app.js builds into a side folder and swaps it in only when the build succeeded.
  distDir: process.env.ESIM_BUILD_DIR || '.next',
  poweredByHeader: false,
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: false },
  // /de and /de/esim/france show / and /esim/france; src/proxy.ts notes the language.
  async rewrites() {
    return { beforeFiles: [{ source: LANG, destination: '/' }, { source: `${LANG}/esim/:place`, destination: '/esim/:place' }] };
  },
  async redirects() {
    return [{ source: '/contact', destination: '/contacts', permanent: true }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: policy() },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
        ],
      },
      ...['/', '/esim/:place', LANG, `${LANG}/esim/:place`, '/account/:page(login|register)'].map((source) => ({ source, headers: [{ key: 'Content-Security-Policy', value: policy(` ${GOOGLE}`) }] })),
      // Never for search engines. The store pages say it themselves, by the owner's setting (src/lib/seo.ts).
      { source: '/(i|paid|admin|account|api)/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] },
      // Private links and the admin: never cached, never leak their address.
      { source: '/(i|paid|admin|account)/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }, { key: 'Referrer-Policy', value: 'no-referrer' }] },
    ];
  },
};

export default nextConfig;
