// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
const del = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post, apiDelete: del }))
const passkey = vi.hoisted(() => ({ supported: false, get: vi.fn() }))
vi.mock("@/lib/passkey", async (orig) => ({
  ...(await orig<typeof import("@/lib/passkey")>()),
  passkeysSupported: () => passkey.supported,
  getPasskey: passkey.get,
}))

import { ApiError } from "@/api/client"
import type { SecondFactorStatus } from "@/api/secondFactor"
import type { Account } from "./types"
import { SecondFactorCard } from "./SecondFactorCard"
import { SecurityContext } from "./SecurityPage"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
}
const off: SecondFactorStatus = {
  TOTPEnabled: false, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 0, HasSecondFactor: false,
  StepUpMethod: null, StepUpExpiresAt: null,
}
const on: SecondFactorStatus = { ...off, TOTPEnabled: true, TOTPConfirmedAt: "2026-11-20T10:00:00Z", HasSecondFactor: true, RecoveryCodesLeft: 10 }
const CODES = Array.from({ length: 10 }, (_, i) => `AAAA-BBBB-${String(i).padStart(4, "0")}`)
const URI = "otpauth://totp/Cyber%20ICE%20Box:olena%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Cyber%20ICE%20Box"

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

describe("SecondFactorCard", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    vi.clearAllMocks()
    passkey.supported = false
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    document.body.innerHTML = ""
  })

  const body = () => document.body
  // a busy-capable button holds its idle and busy faces; the idle face is its label
  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(body().querySelectorAll("button")).find((b) => label(b) === text) as HTMLButtonElement | undefined
  const input = (id: string) => body().querySelector<HTMLInputElement>(`#${id}`)!
  const type = async (el: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const click = async (el: Element | undefined) => {
    expect(el).toBeDefined()
    await act(async () => { (el as HTMLElement).click() })
  }
  const submit = async (el: Element | undefined) => {
    expect(el).toBeDefined()
    await act(async () => { (el as HTMLElement).closest("form")!.requestSubmit(el as HTMLElement) })
  }
  const render = async (status: SecondFactorStatus, acc: Account = account) => {
    get.mockResolvedValue(status)
    await act(async () => { root.render(<SecondFactorCard account={acc} />) })
  }

  it("shows the status from /second-factor", async () => {
    await render(on)
    expect(get).toHaveBeenCalledWith("/api/auth/second-factor")
    expect(host.textContent).toContain("· налаштовано")
    expect(host.textContent).toContain("Залишилось 10 з 10")
  })

  it("enrols: password, QR and the key, the first code, then the 10 codes once; the status turns on without a loader", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    post.mockResolvedValueOnce({ Secret: "JBSWY3DPEHPK3PXP", URI })
    await submit(button("Продовжити"))
    expect(post).toHaveBeenCalledWith("/api/auth/totp/begin", { CurrentPassword: "secret-pass" })
    expect(body().querySelector('svg[role="img"]')).not.toBeNull()
    expect(Array.from(body().querySelectorAll("#totp-key code span"), (g) => g.textContent)).toEqual(["JBSW", "Y3DP", "EHPK", "3PXP"])

    post.mockResolvedValueOnce({ RecoveryCodes: CODES })
    await type(input("totp-code"), "123 456")
    expect(input("totp-code").value).toBe("123456")
    await submit(button("Підтвердити"))
    expect(post).toHaveBeenLastCalledWith("/api/auth/totp/finish", { Code: "123456" })

    const items = Array.from(body().querySelectorAll("ol li")).map((li) => li.textContent)
    expect(items).toEqual(CODES)
    const done = button("Готово")!
    expect(done.disabled).toBe(true)
    await click(body().querySelector<HTMLInputElement>("#recovery-codes-saved")!)
    expect(done.disabled).toBe(false)
    get.mockReturnValue(new Promise(() => {}))
    await click(done)
    expect(body().querySelector("ol")).toBeNull()
    // the codes are gone from the page once the dialog is done
    expect(body().textContent).not.toContain(CODES[0])
    expect(host.textContent).toContain("· налаштовано")
    expect(host.querySelector(".loading-area")).toBeNull()
  })

  it("goes to the mailbox step when the first factor is held for the mail link", async () => {
    const assign = vi.fn()
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    post.mockResolvedValueOnce({ Secret: "JBSWY3DPEHPK3PXP", URI })
    await submit(button("Продовжити"))
    vi.stubGlobal("location", { ...window.location, assign, href: "https://id.cybericebox.local/profile/?tab=security", origin: "https://id.cybericebox.local" })
    post.mockResolvedValueOnce({ Pending: { Kind: "totp", Email: "o***@example.com", ExpiresAt: "2026-12-24T00:00:00Z", ResendAvailableAt: null } })
    await type(input("totp-code"), "123456")
    await submit(button("Підтвердити"))
    expect(assign).toHaveBeenCalledWith(`/second-factor/?return_to=${encodeURIComponent("https://id.cybericebox.local/profile/?tab=security")}`)
    expect(host.textContent).not.toContain("· налаштовано")
    vi.unstubAllGlobals()
  })

  it("after a sign-in with a recovery code asks for the two-step page, and not otherwise", async () => {
    const recover = vi.fn()
    const security = { active: null, report: () => {}, back: () => {}, open: () => {}, recover }
    get.mockResolvedValue(on)
    await act(async () => { root.render(<SecurityContext value={security}><SecondFactorCard account={account} /></SecurityContext>) })
    expect(recover).not.toHaveBeenCalled()
    get.mockResolvedValue({ ...on, StepUpMethod: "recovery-code", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() })
    await act(async () => { root.render(<SecurityContext value={security}><SecondFactorCard account={account} refreshKey={1} /></SecurityContext>) })
    expect(recover).toHaveBeenCalledTimes(1)
  })

  it("shows the key at once and cleans a pasted code", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    post.mockResolvedValueOnce({ Secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", URI })
    await submit(button("Продовжити"))
    const key = body().querySelector<HTMLElement>("#totp-key")!
    expect(key.querySelector("code")!.className).toContain("grid-cols-4")
    expect(key.querySelectorAll("code span")).toHaveLength(8)
    expect(key.className).not.toContain("invisible")

    const field = input("totp-code")
    expect(field.maxLength).toBe(6)
    expect(field.getAttribute("inputmode")).toBe("numeric")
    expect(field.getAttribute("autocomplete")).toBe("one-time-code")
    expect(document.activeElement).toBe(field)
    const paste = new Event("paste", { bubbles: true, cancelable: true })
    Object.assign(paste, { clipboardData: { getData: () => "123 456" } })
    await act(async () => { field.dispatchEvent(paste) })
    expect(field.value).toBe("123456")
  })

  it("a wrong first code stays beside the code field", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    post.mockResolvedValueOnce({ Secret: "JBSWY3DPEHPK3PXP", URI })
    await submit(button("Продовжити"))
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 23802))
    await type(input("totp-code"), "000000")
    await submit(button("Підтвердити"))
    const field = input("totp-code")
    expect(field.getAttribute("aria-invalid")).toBe("true")
    const describedBy = field.getAttribute("aria-describedby")!
    expect(body().querySelector(`#${describedBy}`)!.textContent).toBe("Неправильний код застосунку-автентифікатора")
  })

  it("closing a dialog forgets the typed password", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    await click(button("Скасувати"))
    await click(button("Налаштувати"))
    expect(input("totp-start-password").value).toBe("")
  })

  it("a code dialog closed and opened again starts empty", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "secret-pass")
    post.mockResolvedValueOnce({ Secret: "JBSWY3DPEHPK3PXP", URI })
    await submit(button("Продовжити"))
    await type(input("totp-code"), "123456")
    await click(button("Скасувати"))
    expect(body().querySelector("#totp-code")).toBeNull()
    expect(body().textContent).not.toContain("JBSW")
    await click(button("Налаштувати"))
    expect(input("totp-start-password").value).toBe("")
  })

  it("a dead session in a dialog goes to sign-in, not an error in the dialog", async () => {
    const actual = await vi.importActual<typeof import("@/api/client")>("@/api/client")
    const replace = vi.fn()
    vi.stubGlobal("location", { ...window.location, replace, href: "https://id.cybericebox.local/profile/?tab=security", origin: "https://id.cybericebox.local" })
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401, headers: { "X-Sign-In-URL": "https://id.cybericebox.local/sign-in/" } })))
    try {
      await render({ ...on, StepUpMethod: "totp", StepUpExpiresAt: new Date(Date.now() + 120_000).toISOString() })
      await click(body().querySelector('button[aria-label="Видалити застосунок-автентифікатор"]')!)
      del.mockImplementationOnce((path: string) => actual.apiDelete(path))
      await submit(button("Видалити"))
      await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
      expect(replace).toHaveBeenCalledWith("https://id.cybericebox.local/sign-in/")
      expect(body().querySelector('[role="dialog"] [role="alert"]')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("a wrong password stays beside the password field", async () => {
    await render(off)
    await click(button("Налаштувати"))
    await type(input("totp-start-password"), "nope")
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 20410))
    await submit(button("Продовжити"))
    expect(input("totp-start-password").getAttribute("aria-invalid")).toBe("true")
    expect(body().querySelector("#totp-start-password-error")).not.toBeNull()
  })

  it("removal is a danger confirmation that steps up with a code first, then deletes", async () => {
    await render(on)
    await click(body().querySelector('button[aria-label="Видалити застосунок-автентифікатор"]')!)
    const confirm = button("Видалити")!
    expect(confirm.className).toContain("bg-danger")
    expect(document.activeElement && label(document.activeElement)).toBe("Скасувати")
    await type(input("totp-remove-code"), "654321")
    post.mockResolvedValueOnce({ Method: "totp", At: "", ExpiresAt: "" })
    del.mockResolvedValueOnce(undefined)
    get.mockReturnValue(new Promise(() => {}))
    await submit(confirm)
    expect(post).toHaveBeenCalledWith("/api/auth/step-up", { Method: "totp", Code: "654321" })
    expect(del).toHaveBeenCalledWith("/api/auth/totp")
    expect(post.mock.invocationCallOrder[0]).toBeLessThan(del.mock.invocationCallOrder[0])
    expect(host.textContent).toContain("· не налаштовано")
  })

  it("a fresh factor step-up removes without asking for a code", async () => {
    await render({ ...on, StepUpMethod: "recovery-code", StepUpExpiresAt: new Date(Date.now() + 120_000).toISOString() })
    expect(host.textContent).toContain("Ви увійшли за кодом відновлення")
    await click(body().querySelector('button[aria-label="Видалити застосунок-автентифікатор"]')!)
    expect(body().querySelector("#totp-remove-code")).toBeNull()
    del.mockResolvedValueOnce(undefined)
    get.mockReturnValue(new Promise(() => {}))
    await submit(button("Видалити"))
    expect(post).not.toHaveBeenCalled()
    expect(del).toHaveBeenCalledTimes(1)
  })

  it("the last factor of a key holder: the refusal stays in the dialog", async () => {
    await render({ ...on, StepUpMethod: "totp", StepUpExpiresAt: new Date(Date.now() + 120_000).toISOString() })
    await click(body().querySelector('button[aria-label="Видалити застосунок-автентифікатор"]')!)
    del.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 23806))
    await submit(button("Видалити"))
    expect(body().querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain("Вашому доступу потрібен другий фактор")
  })

  it("a pending save keeps the other controls enabled", async () => {
    await render({ ...on, StepUpMethod: "totp", StepUpExpiresAt: new Date(Date.now() + 120_000).toISOString() })
    await click(button("Створити нові"))
    const pending = deferred<{ RecoveryCodes: string[] }>()
    post.mockReturnValueOnce(pending.promise)
    await submit(button("Замінити"))
    expect(body().querySelector('[role="dialog"] button[aria-busy="true"]')!.textContent).toContain("Замінюємо…")
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Видалити застосунок-автентифікатор"]')!.disabled).toBe(false)
    await act(async () => { pending.resolve({ RecoveryCodes: CODES }) })
    expect(Array.from(body().querySelectorAll("ol li"))).toHaveLength(10)
  })

  it("regenerating answers step-up required: the code field appears with the message", async () => {
    await render(on)
    await click(button("Створити нові"))
    await type(input("codes-regenerate-code"), "111111")
    post.mockResolvedValueOnce({ Method: "totp", At: "", ExpiresAt: "" })
    post.mockRejectedValueOnce(new ApiError(401, null, undefined, undefined, 53801))
    await submit(button("Замінити"))
    expect(body().querySelector('[role="dialog"] [role="alert"]')!.textContent).toContain("Підтвердьте, що це ви")
  })

  it("an old sign-in goes to a new one with reauth=1", async () => {
    const here = "https://id.cybericebox.local/profile/?tab=security"
    vi.stubGlobal("location", { ...window.location, href: here, origin: "https://id.cybericebox.local" })
    await render(off, { ...account, HasPassword: false })
    await click(button("Налаштувати"))
    post.mockRejectedValueOnce(new ApiError(403, null, undefined, undefined, 60429))
    await submit(button("Продовжити"))
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe(here)
    vi.unstubAllGlobals()
  })

  describe("the confirmation runs out while the app is being set up", () => {
    const byKey: SecondFactorStatus = { ...off, Passkeys: 1, HasSecondFactor: true, RecoveryCodesLeft: 10, StepUpMethod: "passkey" }
    const STEP_UP = () => new ApiError(401, null, undefined, undefined, 53801)
    const finishCalls = () => post.mock.calls.filter(([path]) => path === "/api/auth/totp/finish").length
    // answers by address: the order of the calls is what the tests look at
    let finish: (() => unknown)[]
    beforeEach(() => {
      passkey.supported = true
      passkey.get.mockResolvedValue({ id: "key" })
      finish = []
      post.mockImplementation(async (path: string) => {
        if (path === "/api/auth/totp/begin") return { Secret: "JBSWY3DPEHPK3PXP", URI }
        if (path === "/api/auth/step-up/passkey/begin") return { CeremonyID: "c1", Options: {} }
        if (path === "/api/auth/totp/finish") return (finish.shift() ?? (() => ({ RecoveryCodes: [] })))()
        return undefined
      })
    })
    afterEach(() => { vi.useRealTimers(); post.mockReset(); passkey.get.mockReset() })
    const openScan = async (left: number) => {
      await render({ ...byKey, StepUpExpiresAt: new Date(Date.now() + left).toISOString() })
      await click(button("Налаштувати"))
      await submit(button("Продовжити"))
      await type(input("totp-code"), "123456")
    }

    it("asks for the passkey again and finishes with the same press", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      await openScan(60_000)
      expect(passkey.get).not.toHaveBeenCalled()
      vi.setSystemTime(Date.now() + 61_000)
      await submit(button("Підтвердити"))
      expect(passkey.get).toHaveBeenCalledTimes(1)
      expect(finishCalls()).toBe(1)
      expect(body().querySelector("#totp-code")).toBeNull()
      expect(host.textContent).toContain("· налаштовано")
    })

    it("does the same when only the server knows that it ran out", async () => {
      finish = [() => { throw STEP_UP() }]
      await openScan(60_000)
      await submit(button("Підтвердити"))
      expect(passkey.get).toHaveBeenCalledTimes(1)
      expect(finishCalls()).toBe(2)
      expect(host.textContent).toContain("· налаштовано")
    })

    it("keeps the setup open when the passkey prompt is closed", async () => {
      finish = [() => { throw STEP_UP() }]
      passkey.get.mockRejectedValueOnce(new DOMException("closed", "NotAllowedError"))
      await openScan(60_000)
      await submit(button("Підтвердити"))
      expect(input("totp-code").value).toBe("123456")
      expect(body().querySelector('[role="dialog"] [role="alert"]')).not.toBeNull()
      await submit(button("Підтвердити"))
      expect(host.textContent).toContain("· налаштовано")
    })
  })
})
