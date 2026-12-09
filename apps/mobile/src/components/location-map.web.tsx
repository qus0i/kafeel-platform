/**
 * The apps ship for phones only (annex A-9: no web version). In the browser,
 * used for local testing, the "open in maps" button is enough.
 */
export function LocationMap(_: { latitude: number; longitude: number }) {
  return null;
}
