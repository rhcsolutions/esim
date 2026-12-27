import type { Metadata, Viewport } from 'next';
import { Heebo, Roboto } from 'next/font/google';
import { getLocale, isRtl } from '@/lib/i18n';
import { publicUrl } from '@/lib/settings';
import './globals.css';

// Roboto, with Heebo (its Hebrew sister) for Hebrew: chosen per language in
// globals.css. Both are served from here. The variables sit on <html>.
const roboto = Roboto({ subsets: ['latin'], variable: '--font-roboto', display: 'swap' });
const heebo = Heebo({ subsets: ['hebrew'], variable: '--font-heebo', display: 'swap', preload: false });

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(publicUrl()),
    title: 'Travel eSIM | eSIM Heimman',
    description: 'Mobile data abroad without swapping SIM cards. Your eSIM arrives by email, ready to install.',
    // Not indexed for now: people arrive with a link or a gift code.
    robots: { index: false, follow: false },
    referrer: 'strict-origin-when-cross-origin',
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#121829' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={isRtl(locale) ? 'rtl' : 'ltr'} className={`${roboto.variable} ${heebo.variable}`}>
      <body>{children}</body>
    </html>
  );
}
