import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { adminCount, currentAdmin, homeOf } from '@/lib/auth';
import { getSecret } from '@/lib/settings';
import { signInCheckOn } from '@/lib/turnstile';
import { moveOpen } from '@/lib/main-site';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sign in | eSIM admin' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const me = await currentAdmin();
  if (me) redirect(homeOf(me));
  const fromMain = (await searchParams).from === 'main';
  const none = adminCount() === 0;
  return (
    <div className="adm">
      <main className="mx-auto w-full max-w-sm px-4 py-16" id="main">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.png" alt="" width={34} height={34} />
          <h1 className="heading-xl">eSIM Heimman</h1>
        </div>
        {fromMain && (
          <p className="mb-4 rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
            That link from rhcsolutions.com could not be used: it works once, for one minute{moveOpen() ? '' : ', and only until the move is finished'}. {moveOpen() ? 'Open it again from the eSIMs page there.' : 'Sign in below.'}
          </p>
        )}
        {none ? (
          <div className="card-dark text-sm text-text-secondary">
            <p>Nobody can sign in here yet. This app is set up from the admin of rhcsolutions.com: open its eSIMs page and press “Move to esim.heimman.com”.</p>
          </div>
        ) : (
          <LoginForm siteKey={signInCheckOn() ? getSecret('TURNSTILE_SITE_KEY') : ''} />
        )}
      </main>
    </div>
  );
}
