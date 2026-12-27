/** The first and last 4 characters of a stored secret, to tell keys apart. Nothing for a short one: that would give too much of it away. */
export const secretEnds = (value: string) => (value.length >= 16 ? `${value.slice(0, 4)}…${value.slice(-4)}` : '');
