import { redirect } from 'next/navigation';
import { currentAdmin, homeOf } from '@/lib/auth';
import Translations from './Translations';

export default async function TranslationsPage() {
  const me = await currentAdmin();
  if (me?.role !== 'super') redirect(me ? homeOf(me) : '/admin/login');
  return <Translations />;
}
