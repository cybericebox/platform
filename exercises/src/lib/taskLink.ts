/**
 * The address a link of a task's text opens for the participant: https, a path of the site or an anchor. Anything else is
 * shown to them as plain text, so the editor asks for an address that passes the same rule.
 */
export function taskLinkHref(href: unknown): string | null {
  if (typeof href !== "string" || !href || /[\\\r\n\t]/.test(href) || href.startsWith("//")) return null
  if (href.startsWith("/") || href.startsWith("#")) return href
  try {
    const url = new URL(href)
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null
  } catch { return null }
}
