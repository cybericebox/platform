// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { hosts } from "@/lib/hosts"
import { LanguageSwitch } from "./LanguageSwitch"

vi.mock("next/navigation", () => ({ usePathname: () => "/sign-in/" }))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<LanguageSwitch />))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("LanguageSwitch", () => {
  it("shows the current language as text and the other as a link in its own language", () => {
    expect(host.querySelector("nav")!.getAttribute("aria-label")).toBe("Мова")
    expect(host.querySelector('[aria-current="true"]')!.textContent).toBe("Українська")
    const english = host.querySelector('a[hreflang="en"]')!
    expect(english.textContent).toBe("English")
    expect(english.getAttribute("lang")).toBe("en")
    expect(english.getAttribute("href")).toBe("/en/sign-in/")
  })

  it("remembers the choice for every site of the platform and changes the texts without opening a page", async () => {
    const assign = vi.fn()
    vi.stubGlobal("location", { pathname: "/sign-in/", search: "?return_to=x", hash: "", origin: "https://id.example.test", assign })
    const cookie = vi.spyOn(document, "cookie", "set")
    const nav = host.querySelector("nav")
    await act(async () => { host.querySelector<HTMLAnchorElement>('a[hreflang="en"]')!.click() })
    expect(cookie.mock.calls.map(([value]) => value)).toEqual([
      "cib_lang=; Path=/; Max-Age=0",
      `cib_lang=en; Path=/; Domain=.${hosts().cookieDomain}; SameSite=Lax; Secure; Max-Age=31536000`,
    ])
    await vi.waitFor(() => expect(host.querySelector('[aria-current="true"]')!.textContent).toBe("English"))
    expect(host.querySelector("nav")).toBe(nav)
    expect(nav!.getAttribute("aria-label")).toBe("Language")
    expect(document.documentElement.lang).toBe("en")
    expect(assign).not.toHaveBeenCalled()
  })
})
