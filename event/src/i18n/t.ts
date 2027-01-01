// Server- and client-safe i18n wrapper. Everything here reads the language of the moment it is called (utils/language),
// so t() stays synchronous. messages/en.json defines the key set and messages/uk.json carries the same keys (i18n.test).
import type en from "../../messages/en.json"
import {createElement, Fragment, type ReactNode} from "react"
import {getLocale} from "@/utils/language"
import {glue} from "@ui/i18n/shortWords"
import {keepBrand} from "./brand"
import {activeCatalog, type Catalog} from "./catalogs"

type MessageKey = keyof typeof en

export type MessageVars = Record<string, string | number>

/** A key in one catalog; the key itself if unknown. `{name}` placeholders are filled from `vars`, others are left as is. */
export function translate(catalog: Catalog, key: string, vars?: MessageVars): string {
  const message = glue(catalog.messages[key] ?? key)
  if (!vars) return keepBrand(message)
  return keepBrand(message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match))
}

/** Translate a message key to the language shown. */
export function t(key: MessageKey | (string & {}), vars?: MessageVars): string {
  return translate(activeCatalog(), key, vars)
}

/**
 * Like t(), but placeholders may be elements (a link): returns the text split
 * around them (keyed fragments), ready to render as children.
 */
export function tRich(key: MessageKey | (string & {}), vars: Record<string, ReactNode>): ReactNode[] {
  return richParts(t(key), vars)
}

function richParts(text: string, vars: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1]
    // the split of a fixed message never reorders, so the position is a stable key
    return createElement(Fragment, {key: i}, name !== undefined && name in vars ? vars[name] : part)
  })
}

/**
 * tRich for a « · »-separated credit line: each segment becomes an unbreakable
 * (nowrap) span and keeps its trailing dot, so lines break only after a separator.
 * `groupFrom` glues the segments from that index on into one inline-block group:
 * the group moves to the next line whole and splits (at its dots) only when it
 * cannot fit a line by itself.
 */
export function tSegments(key: MessageKey | (string & {}), vars: Record<string, ReactNode>, {groupFrom}: {groupFrom?: number} = {}): ReactNode[] {
  const parts = t(key).split(" · ")
  const last = parts.length - 1
  const segment = (part: string, i: number): ReactNode[] => [
    createElement("span", {key: i, style: {whiteSpace: "nowrap"}}, ...richParts(part, vars), i < last ? " ·" : null),
    i < last ? " " : null,
  ]
  if (groupFrom === undefined || groupFrom <= 0 || groupFrom > last) return parts.flatMap(segment)
  return [
    ...parts.slice(0, groupFrom).flatMap(segment),
    createElement("span", {key: "group", style: {display: "inline-block"}}, ...parts.slice(groupFrom).flatMap((part, j) => segment(part, groupFrom + j))),
  ]
}

/**
 * Translate a counted message. Plural keys come in three forms — `key.one`,
 * `key.few`, `key.many` — in both catalogs (en repeats its plural in few/many).
 * `{count}` is always available to the message.
 */
export function tPlural(key: string, count: number, vars?: MessageVars): string {
  const category = new Intl.PluralRules(getLocale()).select(count)
  const form = category === "one" || category === "few" ? category : "many"
  return t(`${key}.${form}`, {count, ...vars})
}
