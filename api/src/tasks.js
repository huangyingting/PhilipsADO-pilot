/** Trims leading and trailing spaces so the same task isn't listed twice. */
export function normaliseTitle(title) {
  return String(title).trim();
}
