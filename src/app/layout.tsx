import type { Metadata, Viewport } from 'next';
import { Space_Grotesk, Manrope, Heebo } from 'next/font/google';
import { getLocale, isRtl } from '@/lib/i18n';
import { publicUrl } from '@/lib/settings';
import './globals.css';

// Brand font, with Manrope for Cyrillic and Greek and Heebo for Hebrew
// (chosen per language in globals.css). The variables sit on <html>.
const grotesk = Space_Grotesk({ subsets: ['latin'], variable: '--font-space-grotesk', display: 'swap' });
const manrope = Manrope({ subsets: ['latin', 'cyrillic', 'greek'], variable: '--font-manrope', display: 'swap', preload: false });
const heebo = Heebo({ subsets: ['hebrew'], variable: '--font-heebo', display: 'swap', preload: false });

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(publicUrl()),
    title: 'Travel eSIM | RHC Solutions',
    description: 'Mobile data abroad without swapping SIM cards. Your eSIM arrives by email, ready to install.',
    // Not indexed for now: people arrive with a link or a gift code.
    robots: { index: false, follow: false },
    referrer: 'strict-origin-when-cross-origin',
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#070A19' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={isRtl(locale) ? 'rtl' : 'ltr'} className={`${grotesk.variable} ${manrope.variable} ${heebo.variable}`}>
      <body>{children}</body>
    </html>
  );
}
