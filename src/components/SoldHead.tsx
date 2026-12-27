import { MdPublic } from 'react-icons/md';
import { hasFlag } from '@/lib/destinations';

/** The top line of an eSIM or an order: flag, title, a line below, and what belongs at the end. */
export default function SoldHead({ code, title, line, end }: { code: string; title: string; line: React.ReactNode; end?: React.ReactNode }) {
  return (
    <header>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {hasFlag(code) ? <img src={`/flags/${code}.svg`} alt="" width={42} height={28} /> : <MdPublic aria-hidden="true" />}
      <div><strong>{title}</strong><span>{line}</span></div>
      {end}
    </header>
  );
}
