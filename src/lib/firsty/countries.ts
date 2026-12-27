/**
 * ISO 3166-1 alpha-2 country codes, for the destination picker on /admin.
 * Names come from the browser (Intl.DisplayNames), so this file is codes only.
 */
export const COUNTRY_CODES =
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(
    ' ',
  );

/** Regions a plan covering several countries can be listed under in the store. */
export const REGIONS: Record<string, string> = {
  europe: 'Europe',
  asia: 'Asia',
  'middle-east': 'Middle East',
  africa: 'Africa',
  'north-america': 'North America',
  'latin-america': 'Latin America',
  caribbean: 'Caribbean',
  oceania: 'Oceania',
};

/** Country names as English price lists write them, next to the ones the platform knows. */
const ALIASES: Record<string, string> = {
  'democratic republic of the congo': 'CD', 'republic of the congo': 'CG', 'hong kong': 'HK', macao: 'MO', macau: 'MO', myanmar: 'MM', palestine: 'PS', turkey: 'TR', turkiye: 'TR',
  'czech republic': 'CZ', 'ivory coast': 'CI', 'saint martin': 'MF', 'saint vincent and grenadines': 'VC', 'bosnia and herzegovina': 'BA', swaziland: 'SZ', 'u.s. virgin islands': 'VI', 'united states of america': 'US', 'saint barthelemy': 'BL',
};
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[’‘]/g, "'").replace(/\bst\.? /g, 'saint ').replace(/\s+/g, ' ').trim();
let byName: Map<string, string> | null = null;
/** The code of a country by its English name, or ''. */
export function countryByName(name: string): string {
  if (!byName) {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    byName = new Map(COUNTRY_CODES.map((c) => [plain(names.of(c) || c), c]));
    for (const [n, c] of Object.entries(ALIASES)) byName.set(n, c);
  }
  return byName.get(plain(name)) || '';
}

/** Shown first in the store. */
export const POPULAR = 'US GB FR IT ES DE GR TR AE TH JP PT CH NL AT IL CY EG GE ME'.split(' ');

/** Destination value for the plans that cover every country. */
export const GLOBAL_DESTINATION = 'global';
