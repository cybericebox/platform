// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react"
import {afterEach, expect, it, vi} from "vitest"
import {setLang} from "@/utils/language"
import {LanguageSwitch} from "./LanguageSwitch"

const refresh = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({useRouter: () => ({refresh})}))
afterEach(() => {cleanup(); setLang("uk"); refresh.mockClear()})

it("changes the texts in place, keeps what was typed and remembers the choice", async () => {
    const written: string[] = []
    Object.defineProperty(document, "cookie", {configurable: true, get: () => "", set: (value: string) => {written.push(value)}})
    render(<><input defaultValue="" aria-label="field" /><LanguageSwitch /></>)
    const field = screen.getByLabelText("field") as HTMLInputElement
    fireEvent.change(field, {target: {value: "typed by hand"}})
    const english = screen.getByRole("button", {name: "English"})
    await act(async () => {fireEvent.click(english)})
    await waitFor(() => expect(screen.getByRole("group", {name: "Language"})).toBeTruthy())
    expect(english.getAttribute("aria-pressed")).toBe("true")
    expect(field.value).toBe("typed by hand")
    expect(document.documentElement.lang).toBe("en")
    expect(written.at(-1)).toContain("cib_lang=en; Path=/; Domain=.example.test")
    expect(refresh).toHaveBeenCalledOnce()
    delete (document as unknown as {cookie?: string}).cookie
})
