// @vitest-environment node
import {createElement} from "react"
import {renderToString} from "react-dom/server"
import {expect, it} from "vitest"
import {apiErrorMessage} from "./apiError"
import {loadCatalog} from "./catalogs"
import {LanguageProvider} from "./LanguageProvider"
import {t} from "./t"
import {useT} from "./useT"

// The server renders requests of both languages at once: each page reads the language of its own request, in a
// component that takes t from useT() and in a helper that calls t() directly.
const helper = () => `${t("lang.label")} ${apiErrorMessage(9999, t("error.generic"))}`
function Page() {
    const own = useT()
    return createElement("p", null, own("lang.label"), "|", helper())
}
const render = (lang: "uk" | "en") => renderToString(createElement(LanguageProvider, {lang, children: createElement(Page)}))

it("renders each request in its own language", async () => {
    await loadCatalog("en")
    for (const lang of ["en", "uk", "en"] as const) {
        const html = render(lang)
        expect(html).toContain(lang === "en" ? "Language" : "Мова")
        expect(/[а-яіїє]/i.test(html)).toBe(lang === "uk")
    }
    // outside a render the server has no request language: Ukrainian
    expect(t("lang.label")).toBe("Мова")
})
