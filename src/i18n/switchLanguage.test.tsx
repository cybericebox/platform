// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { getLang, setLang } from "@/lib/language"
import { localizedError } from "./apiError"
import { switchLanguage } from "./switchLanguage"
import { getLocale } from "@/lib/language"
import { retitle, t } from "./t"
import { useT } from "./useT"

function Form() {
  const t = useT()
  return <label>{t("lang.label")}<input defaultValue="" /></label>
}

afterEach(() => { cleanup(); setLang("uk") })

describe("switching the language in place", () => {
  it("changes the texts and keeps what was typed", async () => {
    render(<Form />)
    const input = screen.getByLabelText("Мова")
    fireEvent.change(input, { target: { value: "typed by hand" } })
    await act(() => switchLanguage("en"))
    expect(screen.getByLabelText("Language")).toBe(input)
    expect((input as HTMLInputElement).value).toBe("typed by hand")
    expect(document.documentElement.lang).toBe("en")
    expect(getLocale()).toBe("en-GB")
  })

  it("changes error texts and our tab title, and leaves others", async () => {
    const title = t("exercises.meta.title")
    const error = localizedError(null)
    await switchLanguage("en")
    expect(localizedError(null)).not.toBe(error)
    expect(retitle(title)).toBe(t("exercises.meta.title"))
    expect(retitle(title)).not.toBe(title)
    expect(retitle("something else")).toBe("something else")
  })

  it("keeps the last of two quick choices", async () => {
    await Promise.all([switchLanguage("en"), switchLanguage("uk")])
    expect(getLang()).toBe("uk")
  })
})