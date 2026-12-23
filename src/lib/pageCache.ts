// What the pages already read, kept in memory for the life of the tab: a page opened again shows it at once while
// the same read runs quietly behind. It belongs to one account with one set of rights: clearPageCache() on any change.
import { useCallback, useState, type Dispatch, type SetStateAction } from "react"

/** Fired on window by the API client when the server refuses a request (403): the rights may have changed. */
export const ACCESS_REFUSED_EVENT = "cib:access-refused"

// The newest ones are kept: a day of searching must not grow the tab without end.
export const MAX_ENTRIES = 150
const entries = new Map<string, unknown>()
// Bumped by clearPageCache: a screen that was mounted before the clear can no longer write into the cache.
let generation = 0

export function clearPageCache(): void {
  entries.clear()
  generation += 1
}

export function hasCached(key: string): boolean {
  return entries.has(key)
}

export function recall<T>(key: string): T | undefined {
  return entries.get(key) as T | undefined
}

/** For code that keeps its own state: stores the value unless the cache was cleared since `since` (see cacheGeneration). */
export function remember(key: string, value: unknown, since: number): void {
  if (since !== generation) return
  entries.delete(key)
  entries.set(key, value)
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!)
}

export function cacheGeneration(): number {
  return generation
}

/**
 * useState whose value survives leaving the page. `key` names the data (include the record id and the parameters).
 * On a key change with nothing kept, the value starts over, so one record never shows under another's name;
 * `keepPrevious` leaves the old value instead (the same list under another filter or period).
 */
export function useCachedState<T>(key: string, initial: T, keepPrevious = false): [T, Dispatch<SetStateAction<T>>] {
  const [born] = useState(() => generation)
  const [state, setState] = useState(() => ({ key, value: entries.has(key) ? (entries.get(key) as T) : initial }))
  let value = state.value
  if (state.key !== key) {
    value = entries.has(key) ? (entries.get(key) as T) : keepPrevious ? state.value : initial
    setState({ key, value })
  }
  const set = useCallback((next: SetStateAction<T>) => {
    setState((previous) => {
      // An answer that arrives for a record the screen has left is dropped.
      if (previous.key !== key) return previous
      const value = typeof next === "function" ? (next as (current: T) => T)(previous.value) : next
      remember(key, value, born)
      return { key, value }
    })
  }, [key, born])
  return [value, set]
}
