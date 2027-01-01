// Static-export-safe i18n. The export is built once per language (lib/language), and a page can switch to the other one in
// place: the catalog of the build is bundled, the other is a chunk loaded on demand. Everything here reads the language of
// the moment it is called, so t() stays synchronous. Components take t from useT() (useT.ts), which renders them again on
// a switch. messages/en.json and messages/uk.json carry the same keys (catalogParity.test).
import type en from "../../messages/en.json"
import { getLocale } from "@/lib/language"
import { glue } from "@ui/i18n/shortWords"
import { keepBrand } from "./brand"
import { activeCatalog, loadedCatalogs } from "./catalogs"

type MessageKey = keyof typeof en

export type MessageVars = Record<string, string | number>

/**
 * Translate a key to the active language; the key itself if unknown. `{name}` placeholders are filled from `vars`;
 * `{{variable}}` template tokens and placeholders without a matching var are left as they are.
 */
export function t(key: MessageKey | string, vars?: MessageVars): string {
  const msg = glue(activeCatalog().messages[key] ?? key)
  if (!vars) return keepBrand(msg)
  return keepBrand(msg.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (m, name: string) => (name in vars ? said(key, vars[name]) : m)))
}

// The counts the shared tables tell («Усього: 209 871») are grouped like every other number of the panel.
function said(key: string, value: string | number): string {
  return typeof value === "number" && key.startsWith("ui.table.") ? value.toLocaleString(getLocale()) : String(value)
}

/** A tab title written by the build in either language (app/layout metadata), in the active one. Others stay. */
export function retitle(title: string): string {
  const ours = loadedCatalogs().some((catalog) => keepBrand(glue(catalog.messages["meta.title"] ?? "")) === title)
  return ours ? t("meta.title") : title
}
