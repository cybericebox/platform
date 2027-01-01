// Static-export-safe i18n. The export is built once per language (lib/language), and a page can switch to the other one in
// place: the catalog of the build is bundled, the other is a chunk loaded on demand. Everything here reads the language of
// the moment it is called, so t() stays synchronous. Components take t from useT() (useT.ts), which renders them again on
// a switch. messages/en.json and messages/uk.json carry the same keys (exercisesI18n.test, editorMessages.test).
import type en from "../../messages/en.json"
import { glue } from "@ui/i18n/shortWords"
import { keepBrand } from "./brand"
import { activeCatalog, loadedCatalogs } from "./catalogs"

type MessageKey = keyof typeof en

export type MessageVars = Record<string, string | number>

/**
 * Translate a key to the active language; the key itself if unknown. `{name}` placeholders are filled from `vars`.
 */
export function t(key: MessageKey | string, vars?: MessageVars): string {
  const msg = glue(activeCatalog().messages[key] ?? key)
  if (!vars) return keepBrand(msg)
  return keepBrand(msg.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)))
}

// The messages a page takes its <title> from (app/**: metadata).
const isTitleKey = (key: string) => key === "exercises.meta.title" || key === "exercises.meta.notFound" || key.startsWith("exercises.guide.title.")

/** A tab title written by the build in either language, in the active one. Others stay. */
export function retitle(title: string): string {
  for (const catalog of loadedCatalogs()) {
    const key = Object.keys(catalog.messages).find((name) => isTitleKey(name) && keepBrand(glue(catalog.messages[name]!)) === title)
    if (key) return t(key)
  }
  return title
}
