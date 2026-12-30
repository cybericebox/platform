// A form sent by the browser itself (before the page was ready, or with scripts broken) must not leave what was typed in
// the address. Field names of our forms start with a capital letter or hold «password»; the lower-case `code` and
// `token` of the links we mail are theirs and stay.
const TYPED = new Set(["Email", "Code", "Totp", "RecoveryCode"])
const holdsInput = (name: string) => TYPED.has(name) || /password/i.test(name)

/** The address without the values of form fields, or null when it holds none. */
export function scrubbedAddress(href: string): string | null {
  const url = new URL(href)
  const names = [...url.searchParams.keys()].filter(holdsInput)
  if (!names.length) return null
  for (const name of names) url.searchParams.delete(name)
  return `${url.pathname}${url.search}${url.hash}`
}

/** Takes such values out of the address and of the history entry, before anything reads them. */
export function scrubAddress(): void {
  if (typeof window === "undefined") return
  const clean = scrubbedAddress(window.location.href)
  if (clean !== null) window.history.replaceState(window.history.state, "", clean)
}
