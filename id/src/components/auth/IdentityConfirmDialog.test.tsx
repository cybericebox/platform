// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const passkey = vi.hoisted(() => ({ get: vi.fn(), create: vi.fn() }))
vi.mock("@/lib/passkey", async (orig) => ({
  ...(await orig<typeof import("@/lib/passkey")>()),
  passkeysSupported: () => true,
  getPasskey: passkey.get,
  createPasskey: passkey.create,
}))

import { apiPost, ApiError } from "@/api/client"
import type { SecondFactorStatus } from "@/api/secondFactor"
import { PasskeysCard } from "@/components/profile/PasskeysCard"
import type { Account } from "@/components/profile/types"
import { CONFIRMED_MS, IdentityConfirmDialog } from "./IdentityConfirmDialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: false, CreatedAt: "2026-01-01T00:00:00Z",
}
const factors: SecondFactorStatus = {
  TOTPEnabled: true, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 10, HasSecondFactor: true,
  StepUpMethod: null, StepUpExpiresAt: null,
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
const ok = (data?: unknown) => json(200, { Status: { Code: 10000 }, Data: data })
const refusal = (status: number, code: number) => json(status, { Status: { Code: code } })

describe("IdentityConfirmDialog", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  // the backend: the session is confirmed by POST /step-up; a protected action is refused until then
  let confirmed: boolean
  let status: SecondFactorStatus
  let hasPassword: boolean
  let statusFails: boolean
  let stepUpAnswer: (() => Response) | null
  let calls: { method: string; path: string; body?: unknown }[]

  beforeEach(async () => {
    vi.clearAllMocks()
    confirmed = false
    status = factors
    hasPassword = true
    statusFails = false
    stepUpAnswer = null
    calls = []
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname
      const body = init.body ? JSON.parse(init.body as string) : undefined
      calls.push({ method: init.method ?? "GET", path, body })
      if (path === "/api/auth/second-factor") return statusFails ? refusal(500, 1) : ok(status)
      if (path === "/api/auth/account") return ok({ ...account, HasPassword: hasPassword })
      if (path === "/api/auth/step-up/passkey/begin") return ok({ CeremonyID: "c1", Options: {} })
      if (path === "/api/auth/step-up") {
        if (stepUpAnswer) return stepUpAnswer()
        confirmed = true
        return ok()
      }
      if (path === "/api/auth/passkeys") return ok([])
      if (!confirmed) return refusal(401, 53801)
      if (path === "/api/auth/passkeys/registration/begin") return ok({ CeremonyID: "r1", Options: {} })
      if (path === "/api/auth/passkeys/registration/finish") return ok({ ID: "k1", Name: (body as { Name: string }).Name, CreatedAt: "2026-12-23T00:00:00Z", LastUsedAt: null, Compromised: false, CompromisedAt: null })
      return ok("done")
    }))
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
    await act(async () => { root.render(<IdentityConfirmDialog />) })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    act(() => root.unmount())
    vi.unstubAllGlobals()
    document.body.innerHTML = ""
  })

  const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const dialogs = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))
  const top = () => dialogs().at(-1)!
  const button = (text: string, within: ParentNode = top()) => Array.from(within.querySelectorAll("button")).find((b) => label(b) === text) as HTMLButtonElement
  const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!
  const type = async (el: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const click = async (el: HTMLElement) => { await act(async () => { el.click() }); await tick() }
  // a protected action of some page; the result is collected, not awaited
  const startAction = async () => {
    const result: { value?: unknown; error?: unknown } = {}
    void apiPost("/api/x", {}).then((value) => { result.value = value }, (error) => { result.error = error })
    await tick()
    return result
  }
  // after a confirmation the dialog shows the confirmed picture for a moment
  const closed = () => act(async () => { await new Promise((r) => setTimeout(r, CONFIRMED_MS)) })
  const stepUps = () => calls.filter((c) => c.path === "/api/auth/step-up").map((c) => c.body)

  it("authenticator code: confirms and the action goes on", async () => {
    const result = await startAction()
    await tick()
    expect(document.activeElement).toBe(input("identity-code"))
    expect(button("Підтвердити").disabled).toBe(true)
    await type(input("identity-code"), "123456")
    await click(button("Підтвердити"))
    expect(stepUps()).toEqual([{ Method: "totp", Code: "123456" }])
    expect(result.value).toBe("done")
    expect(top().querySelector('[data-state-picture="confirm"]')!.classList.contains("is-ok")).toBe(true)
    await closed()
    expect(dialogs()).toHaveLength(0)
  })

  it("passkey: runs the ceremony and the action goes on", async () => {
    status = { ...factors, TOTPEnabled: false, Passkeys: 1 }
    passkey.get.mockResolvedValue({ id: "key" })
    const result = await startAction()
    await click(button("Підтвердити ключем доступу"))
    expect(stepUps()).toEqual([{ Method: "passkey", CeremonyID: "c1", Credential: { id: "key" } }])
    expect(result.value).toBe("done")
  })

  it("password: an account without a second factor", async () => {
    status = { ...factors, TOTPEnabled: false, HasSecondFactor: false }
    const result = await startAction()
    await type(input("identity-password"), "secret")
    await click(button("Підтвердити"))
    expect(stepUps()).toEqual([{ Method: "password", Password: "secret" }])
    expect(result.value).toBe("done")
  })

  it("a wrong code stays beside the field, the dialog stays", async () => {
    stepUpAnswer = () => refusal(400, 23802)
    const result = await startAction()
    await type(input("identity-code"), "000000")
    await click(button("Підтвердити"))
    expect(input("identity-code").getAttribute("aria-invalid")).toBe("true")
    expect(dialogs()).toHaveLength(1)
    expect(result).toEqual({})
  })

  const fakeWindow = () => ({ closed: false, opener: null, location: { replace: vi.fn() }, focus: vi.fn(), close: vi.fn() })
  const opens = () => {
    const win = fakeWindow()
    vi.spyOn(window, "open").mockReturnValue(win as unknown as Window)
    return win
  }
  const address = (win: ReturnType<typeof fakeWindow>) => new URL(win.location.replace.mock.calls[0][0] as string)

  it("a sign-in too old for the password happens in the window, over the page that stays", async () => {
    const win = opens()
    const here = window.location.href
    stepUpAnswer = () => refusal(403, 60429)
    await startAction()
    await type(input("identity-code"), "123456")
    await click(button("Підтвердити"))
    const url = address(win)
    expect(url.pathname).toBe("/step-up/")
    expect(url.searchParams.get("window")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe(here)
    expect(window.location.href).toBe(here)
    expect(top().textContent).toContain("Підтвердіть у вікні, що відкрилося.")
  })

  it("Open full screen closes the small window and opens the same page as a tab", async () => {
    const small = opens()
    stepUpAnswer = () => refusal(403, 60429)
    await startAction()
    await type(input("identity-code"), "123456")
    await click(button("Підтвердити"))
    const tab = fakeWindow()
    vi.mocked(window.open).mockReturnValue(tab as unknown as Window)
    await click(button("Відкрити на весь екран"))
    expect(small.close).toHaveBeenCalled()
    expect(vi.mocked(window.open).mock.calls[1][2]).toBeUndefined()
    expect(address(tab).href).toBe(address(small).href)
  })

  it("the recovery code is taken in the window, and the dialog goes on once the server says so", async () => {
    const win = opens()
    const result = await startAction()
    await click(button("Увійти за кодом відновлення"))
    const url = address(win)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toContain("/step-up/?window=1&")
    confirmed = true
    status = { ...factors, StepUpMethod: "recovery-code", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() }
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await tick()
    expect(win.close).toHaveBeenCalled()
    expect(result.value).toBeDefined()
  })

  it("the methods fail to load: error with a retry, nothing to confirm", async () => {
    statusFails = true
    await startAction()
    expect(top().querySelector("[data-load-error]")).not.toBeNull()
    expect(button("Підтвердити").disabled).toBe(true)
    statusFails = false
    await click(button("Спробувати ще раз"))
    expect(input("identity-code")).not.toBeNull()
  })

  it("cancel: the caller gets the refusal; the next action asks again from nothing", async () => {
    const result = await startAction()
    await type(input("identity-code"), "123")
    await click(button("Скасувати"))
    expect(result.error).toBeInstanceOf(ApiError)
    expect((result.error as ApiError).code).toBe(53801)
    await startAction()
    expect(input("identity-code").value).toBe("")
  })

  describe("over the open dialog that adds a passkey", () => {
    const openAdd = async () => {
      const card = document.body.appendChild(document.createElement("div"))
      const cardRoot = createRoot(card)
      await act(async () => { cardRoot.render(<PasskeysCard account={{ ...account, HasPassword: false }} />) })
      await tick()
      await click(button("Додати ключ доступу", card))
      await type(input("passkey-add-name"), "Ноутбук")
      await click(button("Додати"))
      return { card, unmount: () => act(() => cardRoot.unmount()) }
    }
    const escape = async () => {
      await act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })) })
      await tick()
    }

    it("takes the focus and Esc; what was typed stays", async () => {
      const { unmount } = await openAdd()
      expect(dialogs()).toHaveLength(2)
      expect(top().contains(document.activeElement)).toBe(true)
      // the lower dialog cannot steal the focus back
      await act(async () => { input("passkey-add-name").focus() })
      expect(top().contains(document.activeElement)).toBe(true)
      await escape()
      expect(dialogs()).toHaveLength(1)
      expect(input("passkey-add-name").value).toBe("Ноутбук")
      expect(top().querySelector('[role="alert"]')!.textContent).toContain("Підтвердьте, що це ви")
      expect(passkey.create).not.toHaveBeenCalled()
      await escape()
      expect(dialogs()).toHaveLength(0)
      unmount()
    })

    it("after the confirmation the key is added by the same press", async () => {
      passkey.create.mockResolvedValue({ id: "new" })
      const { card, unmount } = await openAdd()
      await type(input("identity-code"), "123456")
      await click(button("Підтвердити"))
      await tick()
      expect(calls.filter((c) => c.path === "/api/auth/passkeys/registration/begin")).toHaveLength(2)
      expect(calls.at(-1)).toMatchObject({ path: "/api/auth/passkeys/registration/finish", body: { Name: "Ноутбук" } })
      await closed()
      expect(dialogs()).toHaveLength(0)
      expect(card.textContent).toContain("Ноутбук")
      unmount()
    })
  })
})
