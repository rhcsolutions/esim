// What is on the front page's pictures, and when: ten scenes that always fit,
// and ten for each big event, made a month before it. No imports, so the tests
// can load it. Each scene names a place, so its picture can link to its plans.

export interface Scene { place: string; what: string }
export interface HeroEvent { id: string; name: string; /** The day itself and the last day its pictures are shown, as YYYY-MM-DD. */ days: (year: number) => [string, string]; scenes: Scene[] }

export const PER_SET = 10;
/** An event's pictures are made, and shown, from this many days before it. */
export const DAYS_BEFORE = 30;
export const BASE = 'base';

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const plus = (day: string, n: number) => iso(Date.parse(day) + n * DAY);

/** Easter Sunday in the western calendar (the Gregorian computus). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return iso(Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1));
}
/** The day after the fourth Thursday of November. */
export function blackFriday(y: number): string {
  const first = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  return iso(Date.UTC(y, 10, 1 + ((4 - first + 7) % 7) + 21 + 1));
}

const s = (place: string, what: string): Scene => ({ place, what });

export const BASE_SCENES: Scene[] = [
  s('PT', 'the old town of Lisbon with its tiled roofs and the river, in golden evening light'),
  s('JP', 'Mount Fuji behind a calm lake with cherry blossom in the foreground, at sunrise'),
  s('IT', 'the colourful houses of the Amalfi coast above a blue sea on a summer morning'),
  s('US', 'the skyline of Manhattan seen across the water at dusk'),
  s('TH', 'long-tail boats in a turquoise bay between limestone cliffs in southern Thailand'),
  s('GR', 'white houses and blue domes on Santorini above the sea at sunset'),
  s('TR', 'hot-air balloons over the rock valleys of Cappadocia at dawn'),
  s('NO', 'a deep Norwegian fjord with a small red cabin and mirror-still water'),
  s('AE', 'the skyline of Dubai rising behind desert dunes in warm light'),
  s('GB', 'the Thames in London with its historic bridges in soft morning mist'),
];

export const EVENTS: HeroEvent[] = [
  {
    id: 'newyear', name: 'New Year', days: (y) => [`${y}-01-01`, `${y}-01-06`],
    scenes: [
      s('AU', 'New Year fireworks over Sydney harbour and its opera house at night'),
      s('FR', 'fireworks and golden lights over the Seine in Paris on New Year’s Eve'),
      s('GB', 'New Year fireworks over the Thames in London, reflected in the water'),
      s('PT', 'New Year fireworks above the bay of Funchal on Madeira, seen from the hills'),
      s('US', 'the winter skyline of New York at midnight with fireworks over the water'),
      s('AE', 'fireworks around the tall towers of Dubai at night'),
      s('DE', 'fireworks over snowy roofs and church towers of an old German town'),
      s('JP', 'a quiet Japanese temple with lanterns and fresh snow on the first morning of the year'),
      s('BR', 'New Year fireworks over the beach of Copacabana in Rio de Janeiro at night'),
      s('CH', 'the first sunrise of the year over snowy Swiss mountains above the clouds'),
    ],
  },
  {
    id: 'valentine', name: 'Valentine’s Day', days: (y) => [`${y}-02-14`, `${y}-02-15`],
    scenes: [
      s('FR', 'a café table with two cups and a red rose, the Eiffel Tower far behind in evening light'),
      s('IT', 'a gondola on a quiet canal in Venice at sunset'),
      s('GR', 'a candle-lit terrace for two above the sea on Santorini at dusk'),
      s('CZ', 'Charles Bridge in Prague with glowing lamps in early morning fog'),
      s('MV', 'a wooden walkway to a villa over a turquoise lagoon in the Maldives at sunset'),
      s('AT', 'a white horse carriage in front of a palace in Vienna with light snow'),
      s('ES', 'an orange-tree courtyard in Seville with a fountain in warm evening light'),
      s('PT', 'a balcony with flowers above the roofs of Porto and the river at sunset'),
      s('ID', 'a flower-filled pool above green rice terraces on Bali in the morning'),
      s('HU', 'the Danube in Budapest at blue hour with the lights of the bridges'),
    ],
  },
  {
    id: 'easter', name: 'Easter', days: (y) => [easter(y), plus(easter(y), 1)],
    scenes: [
      s('NL', 'endless tulip fields with a windmill under a spring sky'),
      s('ES', 'a white village in Andalusia with flower pots on the walls in spring sun'),
      s('IT', 'green hills in Tuscany with cypress trees and poppies in spring'),
      s('GR', 'a whitewashed Greek island lane with bougainvillea and painted eggs in a basket'),
      s('AT', 'an alpine meadow full of crocuses with snowy peaks behind'),
      s('JP', 'a river lined with cherry trees in full blossom'),
      s('FR', 'a castle garden in the Loire valley with blossoming trees'),
      s('PT', 'cliffs of the Algarve covered with spring flowers above a clear sea'),
      s('HR', 'the waterfalls of the Plitvice lakes with fresh green leaves'),
      s('GB', 'lambs in a green English valley with daffodils and stone walls'),
    ],
  },
  {
    id: 'summer', name: 'Summer holidays', days: (y) => [`${y}-07-01`, `${y}-08-31`],
    scenes: [
      s('GR', 'a small Greek beach with clear water, one sailing boat and a stone chapel'),
      s('ES', 'a hidden cove on Mallorca with turquoise water and pine trees'),
      s('IT', 'striped parasols in rows on an Italian beach seen from above'),
      s('HR', 'the old walls of Dubrovnik above a deep blue sea in summer'),
      s('PT', 'surfboards standing in the sand of a wide Portuguese beach at sunset'),
      s('TR', 'a wooden sailing boat in a quiet bay on the Turkish coast'),
      s('FR', 'a lavender field in Provence with an old stone house in the evening'),
      s('US', 'an open road through the red rocks of Utah under a big summer sky'),
      s('IS', 'the midnight sun over an Icelandic waterfall and green cliffs'),
      s('TH', 'a hammock between palm trees on a white beach in Thailand'),
    ],
  },
  {
    id: 'blackfriday', name: 'Black Friday', days: (y) => [blackFriday(y), plus(blackFriday(y), 3)],
    scenes: [
      s('US', 'a New York avenue at blue hour with glowing shop windows and yellow taxis'),
      s('GB', 'a London shopping street in the evening with hanging lights and wet pavement'),
      s('IT', 'the glass-roofed shopping gallery in Milan in warm evening light'),
      s('FR', 'an elegant Paris department store hall with a stained-glass dome'),
      s('JP', 'a Tokyo street at night in colourful light with umbrellas and reflections'),
      s('AE', 'the bright fountain and towers beside a large shopping centre in Dubai at night'),
      s('ES', 'an elegant avenue in Madrid at dusk with lit shop windows'),
      s('TR', 'the lamps and arches of the grand bazaar in Istanbul'),
      s('KR', 'a busy evening market street in Seoul with warm lamps'),
      s('NL', 'a canal street in Amsterdam in late autumn with lit shop windows and bicycles'),
    ],
  },
  {
    id: 'christmas', name: 'Christmas', days: (y) => [`${y}-12-25`, `${y}-12-26`],
    scenes: [
      s('DE', 'a Christmas market with wooden stalls and a big tree in an old German square, light snow'),
      s('FR', 'half-timbered houses in Alsace covered with Christmas lights at dusk'),
      s('AT', 'a snowy Austrian mountain village with a lit church at blue hour'),
      s('FI', 'a log cabin in Lapland under green northern lights with snow-covered trees'),
      s('CZ', 'the old town square of Prague with a Christmas tree and snow on the roofs'),
      s('US', 'a large Christmas tree above an ice rink between tall buildings in New York at night'),
      s('CH', 'a red mountain train crossing a stone bridge in deep Swiss snow'),
      s('GB', 'a cosy English village street with wreaths on the doors and snow'),
      s('EE', 'the medieval square of Tallinn with a Christmas tree and falling snow'),
      s('AU', 'a decorated small pine tree on a sunny Australian beach at Christmas'),
    ],
  },
];

export interface ActiveSet { key: string; event: HeroEvent | null; day: string; from: string; until: string }

/** The events whose month has begun and that are not over, the one that ends first at the front. */
export function activeEvents(now: Date | number = Date.now(), skip: string[] = []): ActiveSet[] {
  const today = iso(+now);
  const y = Number(today.slice(0, 4));
  return EVENTS.filter((e) => !skip.includes(e.id)).flatMap((e) => [y, y + 1].flatMap((year) => {
    const [day, until] = e.days(year);
    const from = plus(day, -DAYS_BEFORE);
    return from <= today && today <= until ? [{ key: `${e.id}-${year}`, event: e, day, from, until }] : [];
  })).sort((a, b) => a.until.localeCompare(b.until));
}

/** When each event is next, for the admin. */
export function nextDays(now: Date | number = Date.now()): { id: string; name: string; key: string; day: string; from: string; until: string }[] {
  const today = iso(+now);
  const y = Number(today.slice(0, 4));
  return EVENTS.map((e) => {
    const year = [y, y + 1].find((v) => e.days(v)[1] >= today)!;
    const [day, until] = e.days(year);
    return { id: e.id, name: e.name, key: `${e.id}-${year}`, day, from: plus(day, -DAYS_BEFORE), until };
  }).sort((a, b) => a.day.localeCompare(b.day));
}

/** The scenes of a set by its key, `base` or `christmas-2027`; null for an unknown one. */
export function scenesOf(key: string): Scene[] | null {
  if (key === BASE) return BASE_SCENES;
  const m = /^([a-z]+)-(20\d\d)$/.exec(key);
  return (m && EVENTS.find((e) => e.id === m[1])?.scenes) || null;
}

export const heroPrompt = (scene: Scene): string =>
  `A very wide view of ${scene.what}, true to how the place really looks. Realistic travel photograph with rich natural colour. The main subject is in the right half; the left third is calm and darker, with room for a heading. No text, no signs with writing, no logos, no brand names, no flags, no maps, no borders, no recognisable people.`;
