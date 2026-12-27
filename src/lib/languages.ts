// Each language in its own name, for the language menus. No imports: the browser uses it too.
export const LANGUAGES: Record<string, string> = {
  en: 'English', bg: 'Български', hr: 'Hrvatski', cs: 'Čeština', da: 'Dansk', nl: 'Nederlands', et: 'Eesti', fi: 'Suomi', fr: 'Français', de: 'Deutsch', el: 'Ελληνικά', hu: 'Magyar', ga: 'Gaeilge', it: 'Italiano',
  lv: 'Latviešu', lt: 'Lietuvių', mt: 'Malti', pl: 'Polski', pt: 'Português', ro: 'Română', sk: 'Slovenčina', sl: 'Slovenščina', es: 'Español', sv: 'Svenska', no: 'Norsk', he: 'עברית', uk: 'Українська', ru: 'Русский', be: 'Беларуская',
  tr: 'Türkçe', sr: 'Српски', bs: 'Bosanski', mk: 'Македонски', sq: 'Shqip', is: 'Íslenska',
};

/** Keep a choice for a year, so the server draws the next page with it. */
export function remember(cookie: 'NEXT_LOCALE' | 'NEXT_CURRENCY', value: string): void {
  document.cookie = `${cookie}=${value}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
}
