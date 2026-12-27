import { searchOn } from '@/lib/seo';
import { publicUrl } from '@/lib/settings';

export const dynamic = 'force-dynamic';

/** Everybody stays out until the owner opens the store to search engines in Settings. */
export function GET() {
  const text = searchOn() ? `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\nDisallow: /api/\nDisallow: /i/\nDisallow: /paid/\n\nSitemap: ${publicUrl()}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n';
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}
