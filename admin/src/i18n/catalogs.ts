// The catalogs of this export: its own is bundled, the other is a chunk loaded on demand (own.ts). Apart from t.ts, so that
// a test which replaces t() keeps the real catalogs behind the error texts.
import { BUILD_LANG, getLang, type Lang } from "@/lib/language"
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

/** The catalogs present so far. */
export function loadedCatalogs(): Catalog[] {
  return Object.values(catalogs)
}
