// The catalogs by language. Ukrainian is bundled; English is a chunk of its own, loaded on demand. Apart from t.ts, so
// that a test which replaces t() keeps the real catalogs behind the error texts.
import messages from "../../messages/uk.json"
import errors from "../../messages/errors.uk.json"
import {getLang, type Lang} from "@/utils/language"

/** `errors` are the overrides of the language over the English error texts. */
export type Catalog = {messages: Record<string, string>; errors: Record<string, string>}

const own: Catalog = {messages, errors}
const catalogs: Partial<Record<Lang, Catalog>> = {uk: own}
const loading: Partial<Record<Lang, Promise<void>>> = {}

export const hasCatalog = (lang: Lang): boolean => !!catalogs[lang]

/** Fetch the catalog of `lang` (once: the same promise while it is on the way). A failed download can be tried again. */
export function loadCatalog(lang: Lang): Promise<void> {
    if (catalogs[lang]) return Promise.resolve()
    return loading[lang] ??= import("../../messages/en.json").then(
        module => {catalogs.en = {messages: module.default, errors: {}}},
        (error: unknown) => {delete loading[lang]; throw error},
    )
}

/** The catalog of `lang`, loaded if need be. */
export async function catalogOf(lang: Lang): Promise<Catalog> {
    await loadCatalog(lang)
    return catalogs[lang] ?? own
}

/** The catalog of the active language. */
export function activeCatalog(): Catalog {
    return catalogs[getLang()] ?? own
}
