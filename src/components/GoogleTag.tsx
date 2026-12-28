import { cookies } from 'next/headers';
import { googleIds } from '@/lib/google';
import { tagStart } from '@/lib/track';

/**
 * Google's tag on the store pages (Google's "advanced consent mode"): there from
 * the start, with every kind of storage refused until the visitor agrees, so it
 * sets no cookies and tells visits not apart. After a "No, thanks" it is not on
 * the page at all. Never put it on a page whose address is a secret, nor where
 * people type who they are: sign-in and registration load Google only after a
 * yes (Analytics.tsx).
 */
export default async function GoogleTag({ secret = false }: { /** The address holds a gift code. */ secret?: boolean }) {
  const id = googleIds()?.analytics;
  const answer = (await cookies()).get('esim_consent')?.value;
  if (!id || secret || answer === 'no') return null;
  return (
    <>
      <script async src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`} />
      <script dangerouslySetInnerHTML={{ __html: tagStart(id, answer === 'yes') }} />
    </>
  );
}
