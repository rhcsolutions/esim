// Headers for every answer.
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.stripe.com",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // Next's own inline bootstrap needs 'unsafe-inline'; the only outside script is the form's bot check.
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "connect-src 'self' https://challenges.cloudflare.com",
  'upgrade-insecure-requests',
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // app.js builds into a side folder and swaps it in only when the build succeeded.
  distDir: process.env.ESIM_BUILD_DIR || '.next',
  poweredByHeader: false,
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: false },
  // /de and /de/esim/france show / and /esim/france; src/proxy.ts notes the language.
  async rewrites() {
    const lang = '/:lang(bg|hr|cs|da|nl|et|fi|fr|de|el|hu|ga|it|lv|lt|mt|pl|pt|ro|sk|sl|es|sv|no|he|uk|ru|be)';
    return { beforeFiles: [{ source: lang, destination: '/' }, { source: `${lang}/esim/:place`, destination: '/esim/:place' }] };
  },
  async redirects() {
    return [{ source: '/contact', destination: '/contacts', permanent: true }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
        ],
      },
      // Never for search engines. The store pages say it themselves, by the owner's setting (src/lib/seo.ts).
      { source: '/(i|paid|admin|account|api)/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] },
      // Private links and the admin: never cached, never leak their address.
      { source: '/(i|paid|admin|account)/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }, { key: 'Referrer-Policy', value: 'no-referrer' }] },
    ];
  },
};

export default nextConfig;
