/**
 * Takes query parameters out of the address bar once their value is kept elsewhere: no reload, no new history entry.
 * Deferred a task, so every reader of this render has read them and the router has taken over history (it then sees the
 * new address and keeps its own state on the entry).
 */
export function stripQueryParams(names: string[]): void {
  window.setTimeout(() => {
    const url = new URL(window.location.href)
    if (!names.some((name) => url.searchParams.has(name))) return
    for (const name of names) url.searchParams.delete(name)
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`)
  }, 0)
}
