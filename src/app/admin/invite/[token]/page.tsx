import type { Metadata } from 'next';
import { invitedBy } from '@/lib/auth';
import InviteForm from './InviteForm';

export const dynamic = 'force-dynamic';
// The address holds the one-time link: it is not passed on to other sites.
export const metadata: Metadata = { title: 'Choose a password | eSIM admin', referrer: 'no-referrer' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const who = invitedBy(token);
  return (
    <div className="adm">
      <main className="mx-auto w-full max-w-sm px-4 py-16" id="main">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={34} height={34} />
          <h1 className="heading-xl">{who ? 'Choose a password' : 'This link does not work'}</h1>
        </div>
        {who ? <InviteForm token={token} email={who.email} /> : (
          <div className="card-dark space-y-3 text-sm text-text-secondary">
            <p>It has expired or was already used. Ask the person who invited you for a new one.</p>
            <a className="btn-secondary" href="/admin/login">Go to sign-in</a>
          </div>
        )}
      </main>
    </div>
  );
}
