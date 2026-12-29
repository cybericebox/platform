// @vitest-environment jsdom
// "Download my data" on a session without a fresh confirmation: the common dialog asks, or the person signs in
// again and gets the file on return. Never a circle through the sign-in page.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { STORAGE_EXPORT_AFTER_SIGN_IN } from "@/lib/storageKeys"
import { rememberExport, takeExport } from "@/lib/exportAfterSignIn"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { DataExportCard } from "./DataExportCard"
import type { Account } from "./types"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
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
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const render = async (acc: Account = account) => { await act(async () => { root.render(<DataExportCard account={acc} />) }) }
  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => label(b) === text) as HTMLButtonElement
  const press = async (text: string) => { await act(async () => { button(text).click() }) }

  it("gives the file at once on a fresh session", async () => {
    fetch.mockResolvedValueOnce(file())
    await render()
    await press("Експорт JSON: мої дані")
    expect(saved).toEqual(["mine.json"])
  })

  it("keeps the received file at hand, for a browser that dropped the download", async () => {
    fetch.mockResolvedValueOnce(file())
    await render()
    expect(host.querySelector("a[download]")).toBeNull()
    await press("Експорт JSON: мої дані")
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
    await press("Експорт JSON: мої дані")
    expect(host.textContent).toContain("Файл уже видано кілька разів поспіль. Новий можна отримати через 9 хв.")
  })

  // The file is not fetched through the api client, so the card asks the common dialog itself.
  describe("a session without a fresh confirmation", () => {
    const stepUp = () => refused(401, 53801)
    const ask = vi.fn<() => Promise<boolean>>()
    let unregister: () => void
    beforeEach(() => { unregister = registerIdentityConfirm(ask) })
    afterEach(() => unregister())

    it("asks to confirm and downloads with no second press", async () => {
      fetch.mockResolvedValueOnce(stepUp()).mockResolvedValueOnce(file())
      ask.mockResolvedValue(true)
      await render()
      await press("Експорт JSON: мої дані")
      expect(ask).toHaveBeenCalledTimes(1)
      expect(saved).toEqual(["mine.json"])
      expect(window.location.href).toBe(HERE)
      expect(sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)).toBeNull()
    })

    it("cancelled: says why there is no file and leaves no mark", async () => {
      fetch.mockResolvedValueOnce(stepUp())
      ask.mockResolvedValue(false)
      await render()
      await press("Експорт JSON: мої дані")
      expect(host.textContent).toContain("Підтвердьте, що це ви")
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)).toBeNull()
    })

    it("a confirmation that leaves for a new sign-in keeps a mark, not a URL parameter", async () => {
      fetch.mockResolvedValueOnce(stepUp())
      ask.mockReturnValue(new Promise(() => {}))
      await render()
      await press("Експорт JSON: мої дані")
      expect(JSON.parse(sessionStorage.getItem(STORAGE_EXPORT_AFTER_SIGN_IN)!).user).toBe("u1")
    })

    it("still refused after the confirmation: an error, not a circle", async () => {
      fetch.mockImplementation(async () => stepUp())
      ask.mockResolvedValue(true)
      await render()
      await press("Експорт JSON: мої дані")
      expect(ask).toHaveBeenCalledTimes(1)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(host.textContent).toContain("Підтвердьте, що це ви")
    })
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
    await press("Експорт JSON: мої дані")
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBeNull()
  })
})
