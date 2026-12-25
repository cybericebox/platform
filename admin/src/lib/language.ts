// The interface language of this site. The export is built twice (scripts/build-locales.mjs): Ukrainian at the root,
// English under /en (NEXT_PUBLIC_LOCALE=en, basePath in next.config.ts), so a first load is in the right language at once.
// The visitor's choice lives in the cib_lang cookie on the parent domain, like the theme, so every site of the platform
// opens in the same language; the switchers are the only writers. A switch changes the texts in place (i18n/switchLanguage);
// the cookie decides which build the next load opens. The browser language is never guessed: no choice = the address.

import { hosts } from "@/lib/hosts"
import { COOKIE_LANGUAGE } from "@/lib/storageKeys"

export type Lang = "uk" | "en"

/** The language of this build: what the server rendered. */
export const BUILD_LANG: Lang = process.env.NEXT_PUBLIC_LOCALE === "en" ? "en" : "uk"

let current: Lang = BUILD_LANG
const listeners = new Set<() => void>()

/** The language shown now. */
export function getLang(): Lang {
  return current
}

export function subscribeLang(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** BCP-47 locale of the language shown: for Intl, sorting and date formatting, so they match the texts. */
export function getLocale(): "uk-UA" | "en-GB" {
  return current === "en" ? "en-GB" : "uk-UA"
}

/** Only i18n/switchLanguage calls this: the catalog must be loaded first. */
export function setLang(lang: Lang): void {
  if (lang === current) return
  current = lang
  listeners.forEach((listener) => listener())
}

const MAX_AGE = 60 * 60 * 24 * 365

const prefix = (lang: Lang) => (lang === "en" ? "/en" : "")

/**
 * A path of this app in the language shown. For addresses the Next router does not handle (window.location, a plain
 * <a>): next/link and useRouter add the prefix themselves, and usePathname returns the path without it.
 */
export function appPath(path: string): string {
  return prefix(current) + path
}

/**
 * The path without the language prefix. Always one leading slash: "/en//host" (or a backslash) must not turn into a
 * protocol-relative address of another site.
 */
export function barePath(pathname: string): string {
  return "/" + pathname.replace(/^\/en(?=\/|$)/, "").replace(/^[/\\]+/, "")
}

/** The same page (query and hash kept) in `lang`. */
export function pageIn(lang: Lang, { pathname, search, hash }: { pathname: string; search: string; hash: string }): string {
  return prefix(lang) + barePath(pathname) + search + hash
}

/** Keep the choice for a year, for every site of the platform. */
export function rememberLanguage(lang: Lang): void {
  // a choice once kept for this host alone would win over the shared one
  document.cookie = `${COOKIE_LANGUAGE}=; Path=/; Max-Age=0`
  document.cookie = `${COOKIE_LANGUAGE}=${lang}; Path=/; Domain=.${hosts().cookieDomain}; SameSite=Lax; Secure; Max-Age=${MAX_AGE}`
}

/**
 * First script of <head> on every page: the cookie wins over the address, so a visitor who chose the other language is sent
 * to its page before anything else of this one runs (no hydration, no analytics, the one-time token of the address is not
 * read here). After the move address and cookie agree, so it cannot loop. With a token in the address the move sends no
 * Referer. Without a choice the address decides.
 */
export const LANGUAGE_BOOT_SCRIPT = `(function(){try{var l=window.location,p=l.pathname,c=/(?:^|; )${COOKIE_LANGUAGE}=(uk|en)(?:;|$)/.exec(document.cookie);if(!c)return;var en=/^\\/en(\\/|$)/.test(p);if((c[1]==="en")===en)return;var to=en?"/"+p.replace(/^\\/en(?=\\/|$)/,"").replace(/^[\\/\\\\]+/,""):"/en"+p;if(/[?&](?:token|code)=/.test(l.search)){var m=document.createElement("meta");m.name="referrer";m.content="no-referrer";document.head.appendChild(m)}window.stop();l.replace(to+l.search+l.hash)}catch(e){}})()`