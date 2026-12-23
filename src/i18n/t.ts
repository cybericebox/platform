// Static-export-safe i18n wrapper.
// Build-time JSON import — no runtime locale provider, no locale switching.
//
// Two catalogs are maintained: messages/en.json (source of truth for the key set)
// and messages/uk.json (the ACTIVE language). The UI ships in Ukrainian; English
// is kept in sync as the reference/fallback. To switch the active language, change
// `active` and `locale` below. Copy both catalogs to other apps per the DS sync
// procedure (see README).
import en from "../../messages/en.json"
import uk from "../../messages/uk.json"
import { keepBrand } from "./brand"

// `en` defines the canonical key set; `uk` is what users see.
const active = uk
/** The language of the interface: the one of the active catalog. */
export const locale: "uk" | "en" = "uk"
const fallback = en

type MessageKey = keyof typeof en

export type MessageVars = Record<string, string | number>

/**
 * Translate a message key to the active-language (Ukrainian) string.
 * Falls back to English, then to the key itself (safe for static export).
 * `{name}` placeholders are filled from `vars`; `{{variable}}` template tokens
 * and placeholders without a matching var are left as-is.
 */
export function t(key: MessageKey | string, vars?: MessageVars): string {
  const a = (active as Record<string, string>)[key]
  const msg = a ?? (fallback as Record<string, string>)[key] ?? key
  if (!vars) return keepBrand(msg)
  return keepBrand(msg.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (m, name: string) => (name in vars ? String(vars[name]) : m)))
}
