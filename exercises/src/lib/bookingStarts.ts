/**
 * The starts a person may choose for a booking: the server lists every free quarter hour, the browser offers those that
 * are a whole or a half hour on its own clock (a zone's offset is always a number of quarters).
 */
export const offeredStarts = (starts: readonly string[] | null | undefined, now = Date.now()) =>
  (starts ?? []).filter((iso) => new Date(iso).getMinutes() % 30 === 0 && new Date(iso).getTime() > now)

/** The day of an instant on the browser's clock, as the date field holds it. */
export function dayOf(iso: string): string {
  const at = new Date(iso)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`
}
