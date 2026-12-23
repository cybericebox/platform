// @vitest-environment jsdom
// "Sign-in and security" is one card of rows: collapsed at first, one open at a time, links land on their row.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post }))

import type { Account } from "./types"
import { LoginSecurityTab } from "./LoginSecurityTab"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
}
const factors = {
  TOTPEnabled: false, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 0, HasSecondFactor: false,
  StepUpMethod: null as string | null, StepUpExpiresAt: null as string | null,
}

describe("LoginSecurityTab rows", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState(null, "", "/profile/?tab=security")
    get.mockImplementation(async (path: string) => (path === "/api/auth/second-factor" ? factors : []))
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren() })

  const render = async (acc: Account = account, props: { focusGoogle?: boolean; linkError?: string } = {}) => {
    await act(async () => { root.render(<LoginSecurityTab account={acc} linkError={props.linkError ?? null} focusGoogle={props.focusGoogle} onUpdated={vi.fn()} />) })
  }
  const row = (key: string) => host.querySelector<HTMLElement>(`#security-${key}`)!
  const toggle = (key: string) => row(key).querySelector<HTMLButtonElement>("button[aria-controls]")!
  const opened = () => Array.from(host.querySelectorAll("li")).filter((li) => li.querySelector('button[aria-expanded="true"]')).map((li) => li.id)
  const click = async (el: HTMLElement) => { await act(async () => { el.click() }) }
  const type = async (selector: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(selector)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }

  it("shows every row collapsed, with its state", async () => {
    await render()
    expect(opened()).toEqual([])
    expect(Array.from(host.querySelectorAll("h3")).map((h) => h.textContent)).toEqual(["Електронна пошта", "Пароль", "Ключі доступу", "Двоетапна перевірка", "Google"])
    expect(row("email").textContent).toContain("olena@example.com")
    expect(row("email").textContent).not.toContain("Не підтверджено")
    expect(row("password").textContent).toContain("Встановлено")
    expect(row("passkeys").textContent).toContain("Немає")
    expect(toggle("passkeys").textContent).toBe("Додати")
    expect(row("second-factor").textContent).toContain("Вимкнено")
    expect(row("google").textContent).toContain("Не підключено")
    expect(row("google").querySelector("[aria-controls]")).toBeNull()
  })

  it("marks an address that is not confirmed in the closed row", async () => {
    await render({ ...account, EmailConfirmed: false })
    expect(row("email").textContent).toContain("Не підтверджено")
    expect(opened()).toEqual([])
  })

  it("opens one row at a time, keeps the typed text over a collapse and puts the row into the URL", async () => {
    await render()
    await click(toggle("password"))
    expect(opened()).toEqual(["security-password"])
    expect(window.location.hash).toBe("#password")
    expect(toggle("password").textContent).toBe("Згорнути")
    const panel = document.getElementById(toggle("password").getAttribute("aria-controls")!)!
    expect(panel.hidden).toBe(false)
    await type('input[autocomplete="current-password"][name="OldPassword"]', "typed")
    await click(toggle("email"))
    expect(opened()).toEqual(["security-email"])
    expect(panel.hidden).toBe(true)
    await click(toggle("email"))
    expect(opened()).toEqual([])
    expect(window.location.hash).toBe("")
    await click(toggle("password"))
    expect(host.querySelector<HTMLInputElement>('input[name="OldPassword"]')!.value).toBe("typed")
  })

  it("does not collapse a row while its request runs", async () => {
    let resolve: () => void = () => {}
    post.mockReturnValueOnce(new Promise<void>((done) => { resolve = done }))
    await render()
    await click(toggle("password"))
    await type('input[name="OldPassword"]', "OldPassword1")
    await type('input[name="NewPassword"]', "NewPassword1")
    await type('input[name="ConfirmPassword"]', "NewPassword1")
    await act(async () => { row("password").querySelector("form")!.requestSubmit() })
    expect(toggle("password").disabled).toBe(true)
    expect(toggle("email").disabled).toBe(true)
    await act(async () => resolve())
    expect(toggle("password").disabled).toBe(false)
  })

  it("opens the row named in the URL", async () => {
    window.history.replaceState(null, "", "/profile/?tab=security#passkeys")
    await render()
    expect(opened()).toEqual(["security-passkeys"])
  })

  it("opens two-step verification after a sign-in with a recovery code", async () => {
    get.mockImplementation(async (path: string) => path === "/api/auth/second-factor"
      ? { ...factors, StepUpMethod: "recovery-code", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() }
      : [])
    await render()
    expect(opened()).toEqual(["security-second-factor"])
  })

  it.each([
    ["a Google link callback", { focusGoogle: true, linkError: "email_mismatch" }],
    ["an old ?tab=connections link", { focusGoogle: true }],
  ])("%s lands on the Google row", async (_name, props) => {
    await render(account, props)
    expect(document.activeElement).toBe(row("google"))
  })

  it("says in the closed row that the keys could not be loaded", async () => {
    get.mockImplementation(async (path: string) => {
      if (path === "/api/auth/passkeys") throw new Error("offline")
      return factors
    })
    await render()
    expect(row("passkeys").textContent).toContain("Не вдалося завантажити")
    await click(toggle("passkeys"))
    expect(row("passkeys").querySelector("[data-load-error]")).not.toBeNull()
  })

  it("explains in the row why Google cannot be disconnected", async () => {
    await render({ ...account, HasPassword: false, Providers: ["google"] })
    const button = row("google").querySelector("button")!
    expect(button.disabled).toBe(true)
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toContain("єдиний спосіб входу")
    expect(toggle("password").textContent).toBe("Встановити")
  })

  it("removes a passkey with the danger icon button", async () => {
    get.mockImplementation(async (path: string) => path === "/api/auth/passkeys"
      ? [{ ID: "p1", Name: "Laptop", CreatedAt: "2026-12-01T00:00:00Z", LastUsedAt: null, Compromised: false, CompromisedAt: null }]
      : factors)
    await render()
    expect(row("passkeys").textContent).toContain("Ключів: 1")
    const bin = row("passkeys").querySelector('button[aria-label="Видалити ключ доступу: Laptop"]')!
    expect(bin.className).toContain("hover:text-danger")
    expect(bin.className).toContain("focus-visible:bg-danger-bg")
  })
})
