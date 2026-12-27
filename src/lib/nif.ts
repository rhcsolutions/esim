/** A Portuguese tax number: 9 digits, the last one worked out from the others, so a typing mistake is noticed. */
export function isNif(value: string): boolean {
  if (!/^\d{9}$/.test(value)) return false;
  const rest = [...value.slice(0, 8)].reduce((sum, d, i) => sum + Number(d) * (9 - i), 0) % 11;
  return Number(value[8]) === (rest < 2 ? 0 : 11 - rest);
}
