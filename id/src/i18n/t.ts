// Static-export-safe i18n. The export is built once per language (lib/language), and a page can switch to the other one in
// place: the catalog of the build is bundled, the other is a chunk loaded on demand. Everything here reads the language of
// the moment it is called, so t() stays synchronous. Components take t from useT() (useT.ts), which renders them again on
// a switch; a string that outlives a render is kept as a Text (a function or a message key) and resolved when shown.
import { createElement, Fragment, type ReactNode } from "react"
import { BUILD_LANG, getLang, type Lang } from "@/lib/language"
import type en from "../../messages/en.json"
import { glue } from "@ui/i18n/shortWords"
import { keepBrand } from "./brand"
import { loadOther, own } from "@/i18n/own"
import type { Catalog } from "./types"

const catalogs: Partial<Record<Lang, Catalog>> = { [BUILD_LANG]: own }
let loading: Promise<void> | undefined

/** Fetch the catalog of `lang` (once). A failed download can be tried again. */
export function loadCatalog(lang: Lang): Promise<void> {
  if (catalogs[lang]) return Promise.resolve()
  loading ??= loadOther().then(
    (catalog) => { catalogs[lang] = catalog },
    (error: unknown) => { loading = undefined; throw error },
  )
  return loading
}

/** The catalog of the active language. */
export function activeCatalog(): Catalog {
  return catalogs[getLang()] ?? own
}

/** BCP-47 locale of the active language: for Intl and date formatting, so dates match the UI language. */
export function getLocale(): string {
  return getLang() === "en" ? "en-GB" : "uk-UA"
}

// `en` defines the canonical key set (i18n/catalogParity.test).
type MessageKey = keyof typeof en

/** Translate a key to the active language; the key itself if unknown. `{name}` placeholders are filled from `vars`. */
export function t(key: MessageKey | string, vars?: Record<string, string | number>): string {
  const msg = glue(activeCatalog().messages[key] ?? key)
  if (!vars) return keepBrand(msg)
  return keepBrand(msg.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)))
}

/** A counted noun: the message of the plural form of `n` (`key.one`, `key.few`, `key.many`, `key.other`) with {n}. */
export function plural(key: string, n: number): string {
  return t(`${key}.${new Intl.PluralRules(getLocale()).select(n)}`, { n })
}

// The messages a page takes its <title> from (app/**: metadata).
const isTitleKey = (key: string) => key.startsWith("meta.") || key === "signIn.title" || key.startsWith("error.")

/** A tab title written in either language, in the active one. A title that is not ours stays. */
export function retitle(title: string): string {
  const forms = (messages: Record<string, string>, key: string) => {
    const text = keepBrand(glue(messages[key] ?? ""))
    return [keepBrand(messages["meta.titleTemplate"] ?? "%s").replace("%s", () => text), text]
  }
  for (const catalog of Object.values(catalogs)) {
    for (const key of Object.keys(catalog.messages).filter(isTitleKey)) {
      const at = forms(catalog.messages, key).indexOf(title)
      if (at >= 0) return forms(activeCatalog().messages, key)[at]!
    }
  }
  return title
}

/** A text that is shown later than it is made: a message key (or a plain string), or how to build it. */
export type Text = string | (() => string)

// The latest ones are kept: a form shows only the message of its last validation.
const deferred = new Map<string, () => string>()
const KEPT = 200
let deferredId = 0
const DEFERRED = "\u0000text:"

/** For a slot that holds only strings (a react-hook-form message): a token that resolveText() builds when shown. */
export function deferText(make: () => string): string {
  const token = DEFERRED + ++deferredId
  deferred.set(token, make)
  if (deferred.size > KEPT) deferred.delete(deferred.keys().next().value!)
  return token
}

/** The string of a Text in the active language. */
export function resolveText(text: Text): string {
  if (typeof text === "function") return text()
  if (text.startsWith(DEFERRED)) return deferred.get(text)?.() ?? ""
  return activeCatalog().messages[text] === undefined ? text : t(text)
}

/**
 * Like t(), but placeholders may be elements (a link): returns the text split
 * around them (keyed fragments), ready to render as children.
 */
export function tRich(key: MessageKey | string, vars: Record<string, ReactNode>): ReactNode[] {
  return richParts(t(key), vars)
}

function richParts(text: string, vars: Record<string, ReactNode>): ReactNode[] {
  return text
    .split(/(\{\w+\})/)
    .map((part, i) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1]
      // the split of a fixed message never reorders, so the position is a stable key
      // eslint-disable-next-line @eslint-react/no-array-index-key
      return createElement(Fragment, { key: i }, name !== undefined && name in vars ? vars[name] : part)
    })
}

/**
 * tRich for a « · »-separated credit line: each segment becomes an unbreakable
 * (nowrap) span and keeps its trailing dot, so lines break only after a separator.
 * `groupFrom` glues the segments from that index on into one inline-block group:
 * the group moves to the next line whole and splits (at its dots) only when it
 * cannot fit a line by itself.
 */
export function tSegments(
  key: MessageKey | string,
  vars: Record<string, ReactNode>,
  { groupFrom }: { groupFrom?: number } = {}
): ReactNode[] {
  const parts = t(key).split(" · ")
  const last = parts.length - 1
  const segment = (part: string, i: number): ReactNode[] => [
    // segments of a fixed message never reorder, so the position is a stable key
    // eslint-disable-next-line @eslint-react/no-array-index-key
    createElement("span", { key: i, style: { whiteSpace: "nowrap" } }, ...richParts(part, vars), i < last ? " ·" : null),
    i < last ? " " : null,
  ]
  if (groupFrom === undefined || groupFrom <= 0 || groupFrom > last) return parts.flatMap(segment)
  return [
    ...parts.slice(0, groupFrom).flatMap(segment),
    createElement(
      "span",
      { key: "group", style: { display: "inline-block" } },
      ...parts.slice(groupFrom).flatMap((part, j) => segment(part, groupFrom + j))
    ),
  ]
}
