import { afterEach, describe, expect, it, vi } from "vitest"
import { getLang, setLang, subscribeLang } from "@/lib/language"
import { localizedError } from "./apiError"
import { switchLanguage } from "./switchLanguage"
import { deferText, resolveText, retitle, t } from "./t"

const page = () => {
  const assign = vi.fn()
  vi.stubGlobal("document", { cookie: "", documentElement: { lang: "uk" } })
  vi.stubGlobal("window", { location: { pathname: "/sign-in/", search: "", hash: "", origin: "https://id.example.test", assign } })
  return assign
}

afterEach(() => {
  setLang("uk")
  vi.unstubAllGlobals()
})

describe("switching the language in place", () => {
  it("changes every text without opening a page", async () => {
    const assign = page()
    const heard = vi.fn()
    const stop = subscribeLang(heard)
    const stored = () => localizedError(null)
    const token = deferText(() => t("common.cancel"))
    const before = [t("common.cancel"), stored(), resolveText("validation.required"), resolveText(token)]
    await switchLanguage("en")
    expect(getLang()).toBe("en")
    expect(document.documentElement.lang).toBe("en")
    const after = [t("common.cancel"), stored(), resolveText("validation.required"), resolveText(token)]
    after.forEach((text, i) => {
      expect(text).not.toBe(before[i])
      expect(text).not.toMatch(/\p{Script=Cyrillic}/u)
    })
    expect(resolveText("Server said so")).toBe("Server said so")
    expect(heard).toHaveBeenCalledTimes(1)
    await switchLanguage("uk")
    expect(t("common.cancel")).toBe(before[0])
    expect(assign).not.toHaveBeenCalled()
    stop()
  })

  it("rewrites a tab title of ours in the shown language and leaves others", async () => {
    page()
    const title = t("meta.titleTemplate").replace("%s", t("meta.signIn"))
    await switchLanguage("en")
    expect(retitle(title)).toBe(t("meta.titleTemplate").replace("%s", t("meta.signIn")))
    expect(retitle(title)).not.toBe(title)
    expect(retitle("something else")).toBe("something else")
  })

  it("keeps the last of two quick choices", async () => {
    page()
    const first = switchLanguage("en")
    const second = switchLanguage("uk")
    await Promise.all([first, second])
    expect(getLang()).toBe("uk")
  })
})
