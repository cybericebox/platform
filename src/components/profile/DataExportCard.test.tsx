// @vitest-environment jsdom
// "Download my data" on a session that is older than 15 minutes: the person confirms in the profile, or signs in
// again and gets the file on return. Never a circle through the sign-in page.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post }))

import { STORAGE_EXPORT_AFTER_SIGN_IN } from "@/lib/storageKeys"
import { rememberExport, takeExport } from "@/lib/exportAfterSignIn"
import { DataExportCard } from "./DataExportCard"
import type { Account } from "./types"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
}
const factors = {
  TOTPEnabled: false, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 0, HasSecondFactor: false,
  StepUpMethod: null, StepUpExpiresAt: null,
}
const HERE = "https://id.cybericebox.local/profile/?tab=privacy"

const file = () => new Response("{}", { status: 200, headers: { "Content-Disposition": 'attachment; filename="mine.json"' } })
const refused = (status = 403, code = 60429) => new Response(JSON.stringify({ Status: { Code: code, Message: "x" } }), { status })

describe("DataExportCard", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  let fetch: ReturnType<typeof vi.fn>
  let saved: string[]
  let revoked: string[]
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    saved = []
    fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    vi.stubGlobal("location", { ...window.location, href: HERE, origin: "https://id.cybericebox.local" })
    URL.createObjectURL = () => "blob:x"
    revoked = []
    URL.revokeObjectURL = (url) => { revoked.push(url) }
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { if (this.download) saved.push(this.download) })
    get.mockResolvedValue(factors)
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const render = async (acc: Account = account) => { await act(async () => { root.render(<DataExportCard account={acc} />) }) }
  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => label(b) === text) as HTMLButtonElement
  const press = async (text: string) => { await act(async () => { button(text).click() }) }
  const dialog = () => document.body.querySelector('[role="dialog"]')
  const typePassword = async (value: string) => {
    const el = document.body.querySelector<HTMLInputElement>("#export-password")!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const submit = async () => { await act(async () => { dialog()!.querySelector("form")!.requestSubmit() }) }

  it("gives the file at once on a fresh session", async () => {
    fetch.mockResolvedValueOnce(file())
    await render()
    await press("Завантажити мої дані")
    expect(saved).toEqual(["mine.json"])
    expect(dialog()).toBeNull()
  })

  it("keeps the received file at hand, for a browser that dropped the download", async () => {
    fetch.mockResolvedValueOnce(file())
    await render()
    expect(host.querySelector("a[download]")).toBeNull()
    await press("Завантажити мої дані")
    const link = host.querySelector<HTMLAnchorElement>("[role=status] a[download]")!
    expect(link.getAttribute("href")).toBe("blob:x")
    expect(link.download).toBe("mine.json")
    expect(revoked).toEqual([])
    await act(async () => { link.click() })
    expect(saved).toEqual(["mine.json", "mine.json"])
    expect(fetch).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
    expect(revoked).toEqual(["blob:x"])
    root = createRoot(host)
  })

  it("explains the limit of the download and when the next file is possible", async () => {
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ Status: { Code: 70428, Message: "x" } }), { status: 429, headers: { "Retry-After": "540" } }))
    await render()
    await press("Завантажити мої дані")
    expect(host.textContent).toContain("Файл уже видано кілька разів поспіль. Новий можна отримати через 9 хв.")
  })

  it("asks to confirm here and downloads with no second press", async () => {
    fetch.mockResolvedValueOnce(refused()).mockResolvedValueOnce(file())
    post.mockResolvedValueOnce({})
    await render()
    await press("Завантажити мої дані")
    expect(dialog()!.textContent).toContain("Завантажити мої дані?")
    await typePassword("secret-pass")
    await submit()
    expect(post).toHaveBeenCalledWith("/api/auth/step-up", { Method: "password", Password: "secret-pass" })
    expect(saved).toEqual(["mine.json"])
    expect(dialog()).toBeNull()
    expect(window.location.href).toBe(HERE)
  })

  it("keeps a wrong password beside its field", async () => {
    const { ApiError } = await import("@/api/client")
    fetch.mockResolvedValueOnce(refused())
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 20410))
    await render()
    await press("Завантажити мої дані")
    await typePassword("nope")
    await submit()
    expect(document.body.querySelector("#export-password")!.getAttribute("aria-invalid")).toBe("true")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("says so in the dialog when a confirmed session is still refused (an older server), and does not go round", async () => {
    fetch.mockImplementation(async () => refused())
    post.mockResolvedValueOnce({})
    await render()
    await press("Завантажити мої дані")
    await typePassword("secret-pass")
    await submit()
    expect(dialog()!.textContent).toContain("Підтвердження не прийнято. Увійдіть ще раз.")
    expect(button("Увійти ще раз")).toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(window.location.href).toBe(HERE)
  })

  it("without a password or a factor sends to a new sign-in with reauth=1 and leaves a mark, not a URL parameter", async () => {
    fetch.mockResolvedValueOnce(refused())
    await render({ ...account, HasPassword: false, Providers: ["google"] })
    await press("Завантажити мої дані")
    expect(dialog()!.textContent).toContain("Щоб отримати файл, увійдіть ще раз.")
    await submit()
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe(HERE)
    expect(JSON.parse(sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)!).user).toBe("u1")
    expect(post).not.toHaveBeenCalled()
  })

  it("starts the download by itself after the new sign-in, once", async () => {
    rememberExport("u1")
    fetch.mockImplementation(async () => file())
    await render()
    expect(saved).toEqual(["mine.json"])
    expect(sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)).toBeNull()
    act(() => root.unmount())
    root = createRoot(host)
    await render()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("starts nothing for another account, an old mark or a link", async () => {
    expect(takeExport("u1")).toBe(false)
    rememberExport("u2")
    expect(takeExport("u1")).toBe(false)
    rememberExport("u1", Date.now() - 11 * 60_000)
    expect(takeExport("u1")).toBe(false)
    vi.stubGlobal("location", { ...window.location, href: `${HERE}&export=1`, search: "?tab=privacy&export=1" })
    await render()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("a dead session is the ordinary sign-in, without reauth", async () => {
    fetch.mockResolvedValueOnce(refused(401, 40100))
    await render()
    await press("Завантажити мої дані")
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBeNull()
  })
})
