import { redirect } from 'next/navigation';
import { currentAdmin, homeOf } from '@/lib/auth';
import Pictures from './Pictures';

// Each picture costs money at Google: super admins only.
export default async function PicturesPage() {
  const me = await currentAdmin();
  if (me?.role !== 'super') redirect(me ? homeOf(me) : '/admin/login');
  return <Pictures />;
}
