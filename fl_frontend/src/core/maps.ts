/** A place's map, as another site's search for it. */
export function buildMapsSearchUrl(query: string): `https://${string}` {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
