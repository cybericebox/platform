/**
 * GET /api/exercises/format-guide?lang=uk|en: the description of the module format for a language model. The platform
 * owns the text (its assistant reads the same one); the page only copies it.
 */
import { apiGet } from "@/api/client"
import type { Lang } from "@/lib/language"

export type FormatGuide = { Version: string; Language: Lang; Text: string }

export function getFormatGuide(lang: Lang): Promise<FormatGuide> {
  return apiGet<FormatGuide>(`/api/exercises/format-guide?lang=${lang}`)
}
