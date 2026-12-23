// @vitest-environment jsdom
// "Sign-in and security" is short lists of points; a point opens its own page (?section=).
import { act, useState } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get }))

import type { Account } from "./types"
import { LoginSecurityTab } from "./LoginSecurityTab"
import { SECTIONS, type Section } from "./SecurityPage"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account: Account = {
  ID: "u1", FirstName: "Olena", LastName: "K", Email: "olena@example.com", Picture: "", EmailConfirmed: true,
  Role: "user", Providers: [], HasPassword: true, CreatedAt: "2026-01-01T00:00:00Z",
}
const factors = {
  TOTPEnabled: false, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 0, HasSecondFactor: false,
  StepUpMethod: null as string | null, StepUpExpiresAt: null as string | null,
}
const passkey = { ID: "p1", Name: "Laptop", CreatedAt: "2026-12-01T00:00:00Z", LastUsedAt: null, Compromised: false, CompromisedAt: null }
const session = { ID: "s1", UserAgent: "", IP: "10.0.0.1", LastSeen: "2026-10-18T16:16:00Z", CreatedAt: "2026-10-01T10:00:00Z", IsCurrent: true }

describe("Sign-in and security", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  let data: { factors: typeof factors; keys: unknown[] }
  const opened = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    data = { factors, keys: [] }
    get.mockImplementation(async (path: string) =>
      path === "/api/auth/second-factor" ? data.factors : path === "/api/auth/passkeys" ? data.keys : [session])
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren() })

  function Harness({ acc, start }: { acc: Account; start: Section | null }) {
    const [section, setSection] = useState(start)
    return (
      <LoginSecurityTab
        account={acc}
        linkError={null}
        section={section}
        onOpen={(key, mode) => { opened(key, mode); setSection(key) }}
        onBack={() => setSection(null)}
        onUpdated={() => {}}
      />
    )
  }
  const render = async (acc: Account = account, start: Section | null = null) => {
    await act(async () => { root.render(<Harness acc={acc} start={start} />) })
  }
  const row = (key: Section) => host.querySelector<HTMLAnchorElement>(`#security-row-${key}`)
  const page = (key: Section) => host.querySelector<HTMLElement>(`#security-${key}`)!
  const shown = () => SECTIONS.filter((key) => !page(key).hidden)
  const listHidden = () => row("email")!.closest("[hidden]") !== null
  const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click() }) }
  const type = async (selector: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(selector)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }

  it("lists the points in groups with their state, without the recovery codes while there is no factor", async () => {
    await render()
    expect(shown()).toEqual([])
    expect(Array.from(host.querySelectorAll("section[aria-label] > h2"), (h) => h.textContent)).toEqual(["Способи входу", "Додатковий захист", "Пристрої"])
    expect(row("email")!.textContent).toBe("Електронна поштаolena@example.com")
    expect(row("password")!.textContent).toContain("Встановлено")
    expect(row("passkeys")!.textContent).toContain("Немає")
    expect(row("google")!.textContent).toContain("Не підключено")
    expect(row("two-step")!.textContent).toContain("Вимкнено")
    expect(row("recovery")).toBeNull()
    expect(row("sessions")!.textContent).toContain("1 пристрій")
    expect(row("sessions")!.getAttribute("href")).toBe("?tab=security&section=sessions")
  })

  it("counts keys and codes, and marks an address that is not confirmed", async () => {
    data = { factors: { ...factors, Passkeys: 2, HasSecondFactor: true, RecoveryCodesLeft: 8 }, keys: [passkey, { ...passkey, ID: "p2" }] }
    await render({ ...account, EmailConfirmed: false })
    expect(row("passkeys")!.textContent).toContain("2 ключі")
    expect(row("email")!.textContent).toContain("не підтверджено")
    expect(row("two-step")!.querySelector(".text-ok")!.textContent).toBe("Увімкнено")
    expect(row("recovery")!.textContent).toContain("Залишилось 8 з 10")
  })

  it("opens a page alone with the focus on its title, keeps typed text and returns to the row", async () => {
    await render()
    await click(row("password")!)
    expect(opened).toHaveBeenCalledWith("password", undefined)
    expect(shown()).toEqual(["password"])
    expect(listHidden()).toBe(true)
    expect(document.activeElement!.id).toBe("security-password-title")
    await type('input[name="OldPassword"]', "typed")
    await click(page("password").querySelector('button[aria-label="Назад"]')!)
    expect(shown()).toEqual([])
    expect(document.activeElement).toBe(row("password"))
    await click(row("password")!)
    expect(host.querySelector<HTMLInputElement>('input[name="OldPassword"]')!.value).toBe("typed")
  })

  it("opens the two-step page after a sign-in with a recovery code", async () => {
    data.factors = { ...factors, StepUpMethod: "recovery-code", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() }
    await render()
    expect(opened).toHaveBeenCalledWith("two-step", "replace")
    expect(shown()).toEqual(["two-step"])
  })

  it("says in the two-step page that a passkey counts, and leads to the keys", async () => {
    data = { factors: { ...factors, Passkeys: 1, HasSecondFactor: true, RecoveryCodesLeft: 10 }, keys: [passkey] }
    await render(account, "two-step")
    expect(page("two-step").textContent).toContain("Двоетапну перевірку ввімкнено ключем доступу.")
    await click(page("two-step").querySelector('a[href$="section=passkeys"]')!)
    expect(shown()).toEqual(["passkeys"])
  })

  it("says in the row that the keys could not be loaded", async () => {
    get.mockImplementation(async (path: string) => {
      if (path === "/api/auth/passkeys") throw new Error("offline")
      return path === "/api/auth/second-factor" ? factors : []
    })
    await render()
    expect(row("passkeys")!.textContent).toContain("Не вдалося завантажити")
    expect(page("passkeys").querySelector("[data-load-error]")).not.toBeNull()
  })

  it("explains on the Google page why it cannot be disconnected", async () => {
    await render({ ...account, HasPassword: false, Providers: ["google"] }, "google")
    const button = Array.from(page("google").querySelectorAll("button")).find((b) => b.textContent === "Відʼєднати")!
    expect(button.disabled).toBe(true)
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toContain("єдиний спосіб входу")
  })

  it("removes a passkey with the danger icon button", async () => {
    data.keys = [passkey]
    await render(account, "passkeys")
    const bin = page("passkeys").querySelector('button[aria-label="Видалити ключ доступу: Laptop"]')!
    expect(bin.className).toContain("hover:text-danger")
    expect(bin.className).toContain("focus-visible:bg-danger-bg")
  })
})
