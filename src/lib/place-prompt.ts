// What Gemini is asked for. No imports, so the tests can load it.

/** The description of a destination's picture. No flags, maps, writing or faces: those are where generated pictures go wrong or offend. */
export function placePrompt(kind: 'country' | 'region' | 'global', name: string, wishes = ''): string {
  const what =
    kind === 'global' ? 'A wide view from an aeroplane window over clouds and a coastline at sunrise'
    : kind === 'region' ? `A wide landscape that is typical of ${name}`
    : `A wide view of a well-known landscape or city that travellers to ${name} recognise, true to how it really looks`;
  const extra = wishes.replace(/\s+/g, ' ').trim().slice(0, 300);
  return `${what}. Realistic travel photograph, natural daylight, calm sky, the main subject in the middle of the frame with space above and below.${extra ? ` Also: ${extra}.` : ''} No text, no signs with writing, no logos, no flags, no maps, no borders, no recognisable people.`;
}
