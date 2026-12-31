import { shortDateTime } from "@ui/table/shortDate"
// Dates and numbers follow the interface language (i18n/t getLocale).
// Dates and numbers are always formatted through these helpers, never with an
// inline locale literal.
import { getLocale } from "@/lib/language"

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return value.toLocaleString(getLocale(), options)
}

export function formatDateTime(iso: string | null | undefined, options?: Intl.DateTimeFormatOptions): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  // With nothing asked for: the one date of the panel.
  return options ? date.toLocaleString(getLocale(), options) : shortDateTime(date)
}

// The one date of tables and detail pages (@ui/table/shortDate): 06.10, 19:05.
const LIST_DATE: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" }

export function formatListDateTime(iso: string | null | undefined): string {
  return iso ? shortDateTime(iso) : "—"
}

export function formatListDate(iso: string | null | undefined): string {
  // Dots in every language, as the other dates of the panel.
  return formatDateTime(iso, LIST_DATE).replaceAll("/", ".")
}
