// Reads a pasted rate card: a header (Country, 1 GB, 2 GB, …), then for each
// country its name and one price per size. Cells may be separated by new
// lines or tabs. Reading stops at a usage-based list ("€5.84 / GB").
import { countryByName } from './countries.ts';

export interface Cost { country: string; megabytes: number; cents: number }

export function parseRateCard(text: string): { costs: Cost[]; unknown: string[] } {
  const cells = text.split(/[\n\t]+/).map((c) => c.trim()).filter(Boolean);
  const size = /^(\d+(?:\.\d+)?)\s*GB$/i;
  const price = /^€\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,5}(?:[.,]\d{1,2})?)$/;
  const cents = (cell: string) => Math.round(Number(price.exec(cell)![1].replace(/,(?=\d{3})/g, '').replace(',', '.')) * 100);
  const start = cells.findIndex((c) => size.test(c));
  const sizes: number[] = [];
  let i = start;
  for (; i >= 0 && i < cells.length && size.test(cells[i]); i++) sizes.push(Math.round(Number(size.exec(cells[i])![1]) * 1000));
  const costs: Cost[] = [];
  const unknown: string[] = [];
  while (sizes.length && i >= 0 && i < cells.length) {
    const name = cells[i++];
    const row: number[] = [];
    while (i < cells.length && price.test(cells[i])) row.push(cents(cells[i++]));
    if (!row.length) continue; // a heading, or another kind of list
    const country = countryByName(name);
    // A row with a price too few or too many would put prices under the wrong size.
    if (!country || row.length !== sizes.length) unknown.push(name.slice(0, 60));
    else row.forEach((c, n) => costs.push({ country, megabytes: sizes[n], cents: c }));
  }
  return { costs, unknown };
}
