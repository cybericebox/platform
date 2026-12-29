// @vitest-environment jsdom
// The set-up page around an interrupted registration: the documents come before Google, a registered person is told so,
// and a dead link offers a new one.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ usePathname: () => "/setup/", useRouter: () => ({ replace: vi.fn(), push }) }))
vi.mock("@/lib/useGuestOnly", () => ({ useGuestOnly: () => {} }))

import { SetupScreen } from "./SetupScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("SetupScreen, unfinished registration", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  let posts: { url: string; body: Record<string, unknown> }[]
  beforeEach(() => {
    sessionStorage.clear()
    push.mockReset()
    posts = []
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    document.documentElement.setAttribute("data-cfg-terms-url", "https://example.org/terms")
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    document.documentElement.removeAttribute("data-cfg-terms-url")
  })

  const render = async (setup: { status: number; code: number }) => {
    window.history.replaceState(null, "", "/setup/?token=tok&return_to=https%3A%2F%2Fe.test%2F")
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } })
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(String(init.body)) })
        return json({ Status: { Code: 0 }, Data: url.includes("/setup/google") ? { Url: "#google" } : null })
      }
      if (url.includes("/api/auth/setup")) return json({ Status: { Code: setup.code, Message: "m" }, Data: { Email: "o@example.com", FirstName: "", LastName: "", HasProvider: false } }, setup.status)
      return json({ Status: { Code: 0 }, Data: null })
    }))
    await act(async () => { root.render(<SetupScreen />) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }
  const button = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes(text))!
  const click = async (text: string) => {
    await act(async () => { button(text).click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }

  it("asks for the documents before Google, then sends them with the token and the return address", async () => {
    await render({ status: 200, code: 0 })
    await click("Продовжити з Google")
    expect(posts).toEqual([])
    expect(host.textContent).toContain("Умови використання")
    await act(async () => { host.querySelector<HTMLInputElement>('input[name="AcceptTos"]')!.click() })
    await click("Продовжити з Google")
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toContain("/api/auth/setup/google")
    expect(posts[0].body).toEqual({ Token: "tok", AcceptedDocuments: ["terms"], Redirect: "https://e.test/" })
  })

  it("tells a registered person so and leads to the sign-in", async () => {
    await render({ status: 400, code: 20406 })
    expect(host.textContent).toContain("Ви вже зареєстровані")
    await click("Увійти")
    expect(push).toHaveBeenCalledWith("/sign-in?return_to=https%3A%2F%2Fe.test%2F")
  })

  it("offers a new letter for a dead link", async () => {
    await render({ status: 401, code: 50404 })
    await click("Надіслати нове")
    expect(posts.map((p) => p.body)).toEqual([{ Token: "tok", Redirect: "https://e.test/" }])
    expect(host.textContent).toContain("ми надіслали лист")
  })
})
