/** "Chrome · Windows" from a browser's own description, or '' when it says nothing known. No imports: tested on its own. */
export function deviceName(userAgent: string): string {
  const ua = String(userAgent || '');
  const first = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1] || '';
  const browser = first([[/Edg|EdgiOS/, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  const system = first([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'Mac'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']]);
  return [browser, system].filter(Boolean).join(' · ');
}
