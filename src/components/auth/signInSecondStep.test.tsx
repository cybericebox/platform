// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
const guest = vi.hoisted(() => vi.fn())
const push = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post, apiGet: vi.fn(async () => ({})) }))
const search = vi.hoisted(() => ({ value: "" }))
vi.mock("@/lib/useUrlParams", () => ({ useUrlParams: () => new URLSearchParams(search.value) }))
vi.mock("@/lib/useGuestOnly", () => ({ useGuestOnly: guest }))
vi.mock("@/lib/captcha", () => ({ executeCaptcha: async () => "none" }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push }), usePathname: () => "/sign-in/" }))

import { SignInScreen } from "./SignInScreen"
import { loadCatalog } from "@/i18n/t"
import { BUILD_LANG, setLang } from "@/lib/language"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("sign-in with a second factor", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  const assign = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    search.value = "return_to=https%3A%2F%2Fadmin.cybericebox.local%2F"
    vi.stubGlobal("location", { ...window.location, assign, href: "https://id.cybericebox.local/sign-in/" })
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); setLang(BUILD_LANG) })

  it("goes to the second step when the password is not enough", async () => {
    await act(async () => { root.render(<SignInScreen />) })
    for (const [selector, value] of [['input[type="email"]', "olena@example.com"], ['input[type="password"]', "pw"]]) {
      const input = host.querySelector<HTMLInputElement>(selector)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }
    post.mockResolvedValueOnce({ SecondStep: true })
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    await act(async () => {})
    await act(async () => {})
    // the second step is a page of this site: no new document
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/sign-in\/second-step\/\?return_to=https%3A%2F%2Fadmin\.cybericebox\.local%2F$/))
    expect(assign).not.toHaveBeenCalled()
  })

  it("stays in the loaded build when the language was switched in place", async () => {
    await loadCatalog("en")
    setLang("en")
    await act(async () => { root.render(<SignInScreen />) })
    for (const [selector, value] of [['input[type="email"]', "olena@example.com"], ['input[type="password"]', "pw"]]) {
      const input = host.querySelector<HTMLInputElement>(selector)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }
    post.mockResolvedValueOnce({ SecondStep: true })
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    await act(async () => {})
    await act(async () => {})
    // the router of this build adds its own prefix: the address carries none, and no host
    expect(push).toHaveBeenCalledWith("/sign-in/second-step/?return_to=https%3A%2F%2Fadmin.cybericebox.local%2F")
    expect(assign).not.toHaveBeenCalled()
  })

  it("signing in again with reauth=1 sends the way back to the backend and goes there", async () => {
    const back = "https://id.cybericebox.local/profile/?tab=privacy"
    search.value = `reauth=1&return_to=${encodeURIComponent(back)}`
    await act(async () => { root.render(<SignInScreen />) })
    for (const [selector, value] of [['input[type="email"]', "olena@example.com"], ['input[type="password"]', "pw"]]) {
      const input = host.querySelector<HTMLInputElement>(selector)!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
    }
    post.mockResolvedValueOnce({ RedirectURL: back })
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    await act(async () => {})
    await act(async () => {})
    expect(post.mock.calls[0][1]).toMatchObject({ Redirect: back })
    expect(assign).toHaveBeenCalledWith(back)
    // Google takes the way back too
    const google = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Google"))!
    await act(async () => { google.click() })
    expect(window.location.href).toContain(`return_to=${encodeURIComponent(back)}`)
  })

  it("keeps the form for a signed-in person who signs in again", async () => {
    search.value = "reauth=1"
    await act(async () => { root.render(<SignInScreen />) })
    expect(guest).toHaveBeenLastCalledWith(false, undefined)
  })
})
