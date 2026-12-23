// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post }))
const search = vi.hoisted(() => ({ value: "" }))
vi.mock("@/lib/useUrlParams", () => ({ useUrlParams: () => new URLSearchParams(search.value) }))
const passkey = vi.hoisted(() => ({ supported: false, create: vi.fn() }))
vi.mock("@/lib/passkey", async (orig) => ({
  ...(await orig<typeof import("@/lib/passkey")>()),
  passkeysSupported: () => passkey.supported,
  createPasskey: passkey.create,
}))
vi.mock("@/components/QrCode", () => ({ QrCode: ({ value }: { value: string }) => <div data-testid="qr">{value}</div> }))

import { ApiError } from "@/api/client"
import { t } from "@/i18n/t"
import type { SecondFactorStatus } from "@/api/secondFactor"
import { SecondFactorRequiredScreen } from "./SecondFactorRequiredScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pending: SecondFactorStatus = {
  TOTPEnabled: false, TOTPConfirmedAt: null, Passkeys: 0, RecoveryCodesLeft: 0, HasSecondFactor: false,
  StepUpMethod: null, StepUpExpiresAt: null, EnrolmentRequired: true,
}
const RETURN = "https://admin.cybericebox.local/users?x=1"
const CODES = ["AAAAAAAAAAAA", "BBBBBBBBBBBB"]

describe("SecondFactorRequiredScreen", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  const assign = vi.fn()
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
    assign.mockReset()
    passkey.create.mockReset()
    passkey.supported = false
    search.value = `return_to=${encodeURIComponent(RETURN)}`
    vi.stubGlobal("location", { ...window.location, assign, href: "https://id.cybericebox.local/second-factor/", origin: "https://id.cybericebox.local" })
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals() })

  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => label(b) === text)
  const type = async (el: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }
  const click = async (el: Element | undefined) => { await act(async () => { (el as HTMLElement).click() }) }
  const render = async (status: SecondFactorStatus) => {
    get.mockImplementation(async (path: string) => (path === "/api/auth/second-factor" ? status : { Email: "root@example.test" }))
    await act(async () => { root.render(<SecondFactorRequiredScreen />) })
  }

  it("goes straight on when no enrolment is required", async () => {
    await render({ ...pending, EnrolmentRequired: false })
    expect(assign).toHaveBeenCalledWith(RETURN)
  })

  it("sets up the authenticator app, shows the recovery codes once and continues only after they are saved", async () => {
    await render(pending)
    await type(host.querySelector<HTMLInputElement>("#second-factor-password")!, "secret-pass")
    post.mockResolvedValueOnce({ Secret: "ABCDEFGH", URI: "otpauth://totp/x" })
    await click(button(t("secondFactorRequired.totpStart")))
    expect(post).toHaveBeenCalledWith("/api/auth/totp/begin", { CurrentPassword: "secret-pass" })
    expect(host.querySelector('[data-testid="qr"]')?.textContent).toBe("otpauth://totp/x")

    await type(host.querySelector<HTMLInputElement>("#second-factor-code")!, "123456")
    post.mockResolvedValueOnce({ RecoveryCodes: CODES })
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    expect(post).toHaveBeenCalledWith("/api/auth/totp/finish", { Code: "123456" })
    expect(document.body.textContent).toContain(CODES[0])
    expect(assign).not.toHaveBeenCalled()

    await click(document.body.querySelector("#recovery-codes-saved") ?? undefined)
    await click(button(t("recoveryCodes.done")))
    expect(assign).toHaveBeenCalledWith(RETURN)
  })

  it("an old sign-in goes to a new one with reauth=1", async () => {
    await render({ ...pending, HasPassword: false })
    post.mockRejectedValueOnce(new ApiError(403, {}, "sign in again", undefined, 60429))
    await click(button(t("secondFactorRequired.totpStart")))
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe("https://id.cybericebox.local/second-factor/")
  })

  it("a wrong password stays beside the password field", async () => {
    await render(pending)
    await type(host.querySelector<HTMLInputElement>("#second-factor-password")!, "nope")
    post.mockRejectedValueOnce(new ApiError(403, {}, "Invalid old password", undefined, 20410))
    await click(button(t("secondFactorRequired.totpStart")))
    const field = host.querySelector("#second-factor-password")!
    expect(field.getAttribute("aria-invalid")).toBe("true")
    expect(host.querySelector("#second-factor-password-error")?.textContent).toBeTruthy()
    expect(host.querySelector('[data-testid="qr"]')).toBeNull()
  })

  it("a wrong code stays beside the code field", async () => {
    await render(pending)
    post.mockResolvedValueOnce({ Secret: "ABCDEFGH", URI: "otpauth://totp/x" })
    await click(button(t("secondFactorRequired.totpStart")))
    await type(host.querySelector<HTMLInputElement>("#second-factor-code")!, "000000")
    post.mockRejectedValueOnce(new ApiError(400, {}, "bad", undefined, 23802))
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    expect(host.querySelector("#second-factor-code")!.getAttribute("aria-invalid")).toBe("true")
    expect(host.querySelector("#second-factor-code-error")?.textContent).toBeTruthy()
  })

  it("registers a passkey and shows the codes it returns", async () => {
    passkey.supported = true
    await render(pending)
    await type(host.querySelector<HTMLInputElement>("#second-factor-passkey-name")!, "Laptop")
    passkey.create.mockResolvedValueOnce({ id: "cred" })
    post.mockResolvedValueOnce({ CeremonyID: "c1", Options: { publicKey: {} } })
    post.mockResolvedValueOnce({ ID: "p1", RecoveryCodes: CODES })
    await act(async () => { host.querySelectorAll("form")[0]!.requestSubmit() })
    expect(post).toHaveBeenCalledWith("/api/auth/passkeys/registration/begin", {})
    expect(post).toHaveBeenCalledWith("/api/auth/passkeys/registration/finish", { CeremonyID: "c1", Name: "Laptop", Credential: { id: "cred" } })
    expect(document.body.textContent).toContain(CODES[1])
  })

  it("an empty passkey name is refused beside the field", async () => {
    passkey.supported = true
    await render(pending)
    await act(async () => { host.querySelectorAll("form")[0]!.requestSubmit() })
    expect(host.querySelector("#second-factor-passkey-name")!.getAttribute("aria-invalid")).toBe("true")
    expect(post).not.toHaveBeenCalled()
  })

  it("holds the first factor for the mail link: waits, resends, continues once it is active", async () => {
    vi.useFakeTimers()
    try {
      const held = { Kind: "totp", Email: "r***@example.test", ExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), ResendAvailableAt: new Date(Date.now() - 1000).toISOString() }
      await render({ ...pending, HasPassword: false })
      expect(host.querySelector("#second-factor-password")).toBeNull()
      post.mockResolvedValueOnce({ Secret: "ABCDEFGH", URI: "otpauth://totp/x" })
      await click(button(t("secondFactorRequired.totpStart")))
      expect(post).toHaveBeenCalledWith("/api/auth/totp/begin", {})
      await type(host.querySelector<HTMLInputElement>("#second-factor-code")!, "123456")
      post.mockResolvedValueOnce({ RecoveryCodes: [], Pending: held })
      await act(async () => { host.querySelector("form")!.requestSubmit() })
      expect(document.body.textContent).toContain("r***@example.test")
      expect(assign).not.toHaveBeenCalled()

      post.mockResolvedValueOnce({ Pending: { ...held, ResendAvailableAt: new Date(Date.now() + 60_000).toISOString() } })
      await click(button(t("mail.resend")))
      expect(post).toHaveBeenCalledWith("/api/auth/second-factor/resend", undefined)

      get.mockImplementation(async (path: string) => (path === "/api/auth/second-factor" ? { ...pending, EnrolmentRequired: false, HasSecondFactor: true, Pending: null } : { Email: "root@example.test" }))
      await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
      expect(assign).toHaveBeenCalledWith(RETURN)
    } finally {
      vi.useRealTimers()
    }
  })
})
