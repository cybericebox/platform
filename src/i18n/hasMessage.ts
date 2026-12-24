import { activeCatalog } from "./catalogs"

/** Whether the catalog has a message for `key` (for labels of values the server may extend, like error kinds). */
export function hasMessage(key: string): boolean {
  return key in activeCatalog().messages
}
