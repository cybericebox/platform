import {getLang, rememberLanguage, setLang, type Lang} from "@/utils/language"
import {loadCatalog} from "./catalogs"

// The last choice wins when two follow each other faster than a download.
let wanted: Lang | undefined

/**
 * Remember the choice and show this page in it, without loading it again: the form fields, the open dialogs and the
 * loaded data all stay; only the texts change. `refresh` (router.refresh) renders the server part again, for the title.
 */
export async function switchLanguage(lang: Lang, refresh: () => void): Promise<void> {
    wanted = lang
    rememberLanguage(lang)
    try {
        await loadCatalog(lang)
    } catch {
        // The chunk is gone (the site was updated meanwhile): the server renders the page in the chosen language.
        window.location.reload()
        return
    }
    if (wanted !== lang || lang === getLang()) return
    document.documentElement.lang = lang
    setLang(lang)
    refresh()
}
