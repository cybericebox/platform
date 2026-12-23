// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post }))
vi.mock("@/lib/passkey", async (orig) => ({
  ...(await orig<typeof import("@/lib/passkey")>()),
  passkeysSupported: () => true,
  createPasskey: vi.fn().mockResolvedValue({}),
}))

import type { Account } from "./types"
import { PasskeysCard } from "./PasskeysCard"
import { ApiError } from "@/api/client"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
}
const passkey = { ID: "p1", Name: "Laptop", CreatedAt: "2026-12-01T00:00:00Z", LastUsedAt: null, Compromised: false, CompromisedAt: null }
const CODES = ["AAAAAAAAAAAA", "BBBBBBBBBBBB"]

describe("PasskeysCard: adding a passkey", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  const assign = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    get.mockResolvedValue([])
    vi.stubGlobal("location", { ...window.location, assign, href: "https://id.cybericebox.local/profile/?tab=security", origin: "https://id.cybericebox.local" })
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })

  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => label(b) === text)!
  const type = async (id: string, value: string) => {
    const el = document.body.querySelector<HTMLInputElement>(`#${id}`)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const add = async (answer: object) => {
    post.mockResolvedValueOnce({ CeremonyID: "c1", Options: {} }).mockResolvedValueOnce({ ...passkey, ...answer })
    await act(async () => { root.render(<PasskeysCard account={account} />) })
    await act(async () => { button("Додати ключ доступу").click() })
    await type("passkey-add-name", "Laptop")
    await type("passkey-add-password", "secret-pass")
    const confirm = document.body.querySelector<HTMLButtonElement>("[role=dialog] button[type=submit]")!
    await act(async () => { confirm.closest("form")!.requestSubmit(confirm) })
  }
  const codes = () => Array.from(document.body.querySelectorAll("ol li")).map((li) => li.textContent)

  it("shows the recovery codes of the first factor once, until they are confirmed as saved", async () => {
    await add({ RecoveryCodes: CODES })
    expect(codes()).toEqual(CODES)
    expect(button("Готово").disabled).toBe(true)
    await act(async () => { document.body.querySelector<HTMLInputElement>("#recovery-codes-saved")!.click() })
    await act(async () => { button("Готово").click() })
    expect(document.body.textContent).not.toContain(CODES[0])
    expect(host.textContent).toContain("Laptop")
  })

  it("shows no codes for a further passkey", async () => {
    await add({})
    expect(codes()).toEqual([])
    expect(host.textContent).toContain("Laptop")
  })

  it("goes to the mailbox step when the factor is held, and lists no key", async () => {
    await add({ Pending: { Kind: "passkey", Email: "o***@example.com", ExpiresAt: "2026-12-24T00:00:00Z", ResendAvailableAt: null } })
    expect(assign).toHaveBeenCalledWith(`/second-factor/?return_to=${encodeURIComponent("https://id.cybericebox.local/profile/?tab=security")}`)
    expect(host.textContent).not.toContain("Laptop")
  })

  it("an old sign-in without a password goes to a new one with reauth=1", async () => {
    post.mockRejectedValueOnce(new ApiError(403, null, undefined, undefined, 60429))
    await act(async () => { root.render(<PasskeysCard account={{ ...account, HasPassword: false }} />) })
    await act(async () => { button("Додати ключ доступу").click() })
    await type("passkey-add-name", "Laptop")
    const confirm = document.body.querySelector<HTMLButtonElement>("[role=dialog] button[type=submit]")!
    await act(async () => { confirm.closest("form")!.requestSubmit(confirm) })
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe("https://id.cybericebox.local/profile/?tab=security")
  })
})
