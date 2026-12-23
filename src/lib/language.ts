// The interface language of this site. The export is built twice (scripts/build-locales.mjs): Ukrainian at the root,
// English under /en (NEXT_PUBLIC_LOCALE=en, basePath in next.config.ts). The visitor's choice lives in the cib_lang cookie
// on the parent domain, like the theme, so every site of the platform opens in the same language; the switchers are the
// only writers. The browser language is never guessed: no choice = Ukrainian.

import { hosts } from "@/lib/hosts"
import { COOKIE_LANGUAGE } from "@/lib/storageKeys"

export type Lang = "uk" | "en"

export const LANG: Lang = process.env.NEXT_PUBLIC_LOCALE === "en" ? "en" : "uk"
const MAX_AGE = 60 * 60 * 24 * 365

const prefix = (lang: Lang) => (lang === "en" ? "/en" : "")

/**
 * A path of this app in the language of the page. For addresses the Next router does not handle (window.location, a plain
 * <a>): next/link and useRouter add the prefix themselves, and usePathname returns the path without it.
 */
export function appPath(path: string): string {
  return prefix(LANG) + path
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

/** Remember the choice for a year and open the same page in it. */
export function switchLanguage(lang: Lang): void {
  // a choice once kept for this host alone would win over the shared one
  document.cookie = `${COOKIE_LANGUAGE}=; Path=/; Max-Age=0`
  document.cookie = `${COOKIE_LANGUAGE}=${lang}; Path=/; Domain=.${hosts().cookieDomain}; SameSite=Lax; Secure; Max-Age=${MAX_AGE}`
  const target = pageIn(lang, window.location)
  // the address comes from the current one: only this site is ever opened
  const { origin } = window.location
  window.location.assign(new URL(target, origin).origin === origin ? target : "/")
}

/**
 * First script of <head> on the Ukrainian pages: a visitor who chose English is sent to the /en page before anything else
 * of this one runs (no hydration, no analytics, the one-time token of the address is not read here). /en addresses are
 * never touched, so it cannot loop. With a token in the address the move sends no Referer.
 */
export const LANGUAGE_BOOT_SCRIPT = `(function(){try{var l=window.location,p=l.pathname;if(/^\\/en(\\/|$)/.test(p))return;if(!/(?:^|; )${COOKIE_LANGUAGE}=en(?:;|$)/.test(document.cookie))return;if(/[?&](?:token|code)=/.test(l.search)){var m=document.createElement("meta");m.name="referrer";m.content="no-referrer";document.head.appendChild(m)}window.stop();l.replace("/en"+p+l.search+l.hash)}catch(e){}})()`
