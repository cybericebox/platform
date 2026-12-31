import { useEffect } from "react"

/**
 * An entry route draws its page at once, and the address then names that page. Next hears of the new address only after
 * its router has patched history (a parent effect, so later than the page's own) and only with a state that is not its
 * own: hence the timer and the empty state. Without both the header and the menu still think they are on the entry.
 */
export function useNamedAddress(path: string) {
  useEffect(() => {
    const timer = setTimeout(() => window.history.replaceState(null, "", `${path}${window.location.search}${window.location.hash}`))
    return () => clearTimeout(timer)
  }, [path])
}
