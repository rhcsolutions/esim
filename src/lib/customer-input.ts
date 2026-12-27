// What customers type about themselves, checked the same way everywhere.
import type { Details } from './customers';
import { COUNTRY_CODES } from './firsty/countries';

/** The address in small letters, or '' when it is not one. */
export function readEmail(raw: unknown): string {
  const email = String(raw || '').trim().toLowerCase();
  return email.length <= 200 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : '';
}

export function readDetails(raw: { name?: unknown; country?: unknown }): { details: Details | null; problem: string } {
  const name = String(raw.name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
  const country = String(raw.country ?? '');
  if (!name) return { details: null, problem: 'Enter your name.' };
  if (!COUNTRY_CODES.includes(country)) return { details: null, problem: 'Choose the country you live in.' };
  return { details: { name, country }, problem: '' };
}
