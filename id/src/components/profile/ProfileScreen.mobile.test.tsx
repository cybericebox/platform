// @vitest-environment jsdom
// The phone profile is master-detail: the list of sections, then one section. The identity card shows only on the
// list, and "Back to sections" never leaves a loop in the history.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn(), replace: vi.fn(), back: vi.fn() }))
const get = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/profile",
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: nav.back }),
  useSearchParams: () => nav.params,
}))

import { ProfileScreen } from "./ProfileScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account = {
  ID: "u1", FirstName: "Olena", LastName: "Koval", Email: "olena@example.test", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-06-27T10:00:00Z",
}

describe("ProfileScreen on a phone", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    nav.params = new URLSearchParams()
    nav.push.mockReset(); nav.replace.mockReset(); nav.back.mockReset()
    get.mockImplementation(async (path: string) => (path === "/api/auth/account" ? account : []))
    // phone: the desktop media query does not match
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  const render = async () => { await act(async () => { root.render(<ProfileScreen />) }) }
  const button = (text: string) => Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes(text))
  const since = () => host.querySelector("[data-since]")

  it("shows the join date under the title on the list of sections only, with the year spelled out", async () => {
    await render()
    expect(since()!.textContent).toBe("З нами з 27 червня 2026 року")
    expect(since()!.className).toContain("whitespace-nowrap")
    nav.params = new URLSearchParams("tab=profile")
    await render()
    expect(button("Назад до розділів")).toBeDefined()
    expect(since()).toBeNull()
  })

  it("says each section whole, on as many lines as it takes", async () => {
    await render()
    expect(button("Вхід і безпека")!.querySelector(".truncate")).toBeNull()
  })

  it("has no line without a join date", async () => {
    get.mockImplementation(async (path: string) => (path === "/api/auth/account" ? { ...account, CreatedAt: "" } : []))
    await render()
    expect(since()).toBeNull()
  })

  it("on a desktop keeps the line in the left column, and no block of the person anywhere", async () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    nav.params = new URLSearchParams("tab=privacy")
    await render()
    const side = host.querySelector("[data-side]")!
    expect(side.textContent).toContain("З нами з 27 червня 2026 року")
    expect(side.textContent).not.toContain(account.Email)
    expect(host.querySelector("main")!.textContent).not.toContain("Olena Koval")
  })

  it("keeps the bar at the top and opens a page from its top", async () => {
    nav.params = new URLSearchParams("tab=security")
    await render()
    expect(host.querySelector("[data-topbar]")!.className).toContain("sticky top-0")
    expect(host.querySelector("main")!.className).toContain("overflow-visible")
    document.documentElement.scrollTop = 300
    nav.params = new URLSearchParams("tab=security&section=sessions")
    await render()
    expect(document.documentElement.scrollTop).toBe(0)
  })

  it("on a desktop puts the title into the left column, which sticks unless the window is very low", async () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    await render()
    const side = host.querySelector("[data-side]")!
    expect(side.querySelector("h1")).not.toBeNull()
    expect(side.className).toContain("[@media(min-height:500px)]:sticky")
  })

  it("goes back in the history when the section was opened from the list", async () => {
    await render()
    await act(async () => { button("Дані та приватність")!.click() })
    expect(nav.push).toHaveBeenCalledWith("/profile?tab=privacy", { scroll: false })
    nav.params = new URLSearchParams("tab=privacy")
    await render()
    await act(async () => { button("Назад до розділів")!.click() })
    expect(nav.back).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledTimes(1)
  })

  it("replaces the entry when the section came from a link", async () => {
    nav.params = new URLSearchParams("tab=privacy")
    await render()
    await act(async () => { button("Назад до розділів")!.click() })
    expect(nav.back).not.toHaveBeenCalled()
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledWith("/profile", { scroll: false })
  })

  it("goes back one level from a page of sign-in and security", async () => {
    nav.params = new URLSearchParams("tab=security&section=password")
    await render()
    expect(button("Назад до розділів")).toBeUndefined()
    await act(async () => { host.querySelector<HTMLButtonElement>('#security-password button[aria-label="Назад"]')!.click() })
    expect(nav.replace).toHaveBeenCalledWith("/profile?tab=security", { scroll: false })
  })

  it("pushes a page opened from the list and goes back in the history", async () => {
    nav.params = new URLSearchParams("tab=security")
    await render()
    await act(async () => { host.querySelector<HTMLAnchorElement>("#security-row-password")!.click() })
    expect(nav.push).toHaveBeenCalledWith("/profile?tab=security&section=password", { scroll: false })
    nav.params = new URLSearchParams("tab=security&section=password")
    await render()
    await act(async () => { host.querySelector<HTMLButtonElement>('#security-password button[aria-label="Назад"]')!.click() })
    expect(nav.back).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["tab=sessions", "sessions"],
    ["tab=connections", "google"],
    ["tab=connections&error=email_mismatch", "google"],
    ["error=link_failed", "google"],
    ["tab=security&section=two-step", "two-step"],
    ["tab=security&section=nonsense", null],
    ["tab=account", null],
  ])("?%s opens the right page", async (query, section) => {
    nav.params = new URLSearchParams(query)
    await render()
    expect(Array.from(host.querySelectorAll('section[id^="security-"]:not([hidden])'), (el) => el.id)).toEqual(section ? [`security-${section}`] : [])
  })

  it("has no footer: the account menu holds the theme, the cookie settings and the feedback link", async () => {
    nav.params = new URLSearchParams("tab=privacy")
    await render()
    expect(host.querySelector("footer")).toBeNull()
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Меню облікового запису"]')!
    await act(async () => { trigger.focus(); trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })) })
    const items = Array.from(document.body.querySelectorAll('[role="menuitem"]'), (el) => el.textContent)
    for (const name of ["Тема", "Файли cookie", "Надіслати відгук"]) {
      expect(items.some((item) => item?.includes(name)), name).toBe(true)
    }
    expect(document.body.querySelector('[role="menuitem"][aria-label="Налаштування файлів cookie"]')).not.toBeNull()
  })
})
