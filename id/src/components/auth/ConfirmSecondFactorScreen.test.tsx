// @vitest-environment jsdom
// The mail link of the first second factor: confirmed by a click, the recovery codes shown once, a dead session goes
// through sign-in and back to the very link.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: get, apiPost: post }))
const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ usePathname: () => "/confirm-second-factor/", useRouter: () => ({ replace }) }))

import { ApiError } from "@/api/client"
import { t } from "@/i18n/t"
import { ConfirmSecondFactorScreen } from "./ConfirmSecondFactorScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("ConfirmSecondFactorScreen", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  const assign = vi.fn()
  beforeEach(() => {
    get.mockReset(); post.mockReset(); assign.mockReset(); replace.mockReset()
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    window.history.replaceState(null, "", "/confirm-second-factor/?token=abc")
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); sessionStorage.clear() })

  const label = (b: Element) => (b.querySelector(".ib-btn__face") ?? b).textContent?.trim()
  const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => label(b) === text)
  const render = async () => { await act(async () => { root.render(<ConfirmSecondFactorScreen />) }) }

  it("sends nothing on load, confirms on the click and shows the recovery codes", async () => {
    get.mockImplementation(async (path: string) => (path === "/api/auth/second-factor" ? { Pending: null } : { Email: "root@example.test" }))
    post.mockResolvedValueOnce({ Kind: "totp", RecoveryCodes: ["AAAAAAAAAAAA"] })
    await render()
    expect(post).not.toHaveBeenCalled()
    await act(async () => { button(t("confirmSecondFactor.confirm"))!.click() })
    expect(post).toHaveBeenCalledWith("/api/auth/second-factor/confirm", { Token: "abc" }, undefined, { required: false })
    expect(document.body.textContent).toContain("AAAAAAAAAAAA")
  })

  it("drops the token from the address before the first request", async () => {
    const order: string[] = []
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => { order.push("replace") })
    get.mockImplementation(async () => { order.push("request"); return {} })
    await render()
    replaceState.mockRestore()
    expect(order.slice(0, 2)).toEqual(["replace", "request"])
  })

  it("a used-up mail limit offers a new setup", async () => {
    get.mockResolvedValue({})
    post.mockRejectedValueOnce(new ApiError(400, {}, "limit", undefined, 23816))
    await render()
    await act(async () => { button(t("confirmSecondFactor.confirm"))!.click() })
    expect(document.body.textContent).toContain(t("confirmSecondFactor.restart"))
  })

  it("an expired link offers a new setup", async () => {
    get.mockResolvedValue({})
    post.mockRejectedValueOnce(new ApiError(400, {}, "expired", undefined, 23814))
    await render()
    await act(async () => { button(t("confirmSecondFactor.confirm"))!.click() })
    expect(document.body.textContent).toContain(t("confirmSecondFactor.restart"))
    expect(document.querySelector('[data-state-picture="deadlink"]')).not.toBeNull()
  })

  it("a dead session goes to sign-in and comes back to this link", async () => {
    vi.stubGlobal("location", { ...window.location, assign, origin: "https://id.cybericebox.local", href: "https://id.cybericebox.local/confirm-second-factor/" })
    get.mockRejectedValue(new ApiError(401, {}, "no session", "https://id.cybericebox.local/sign-in/"))
    await render()
    expect(String((window.location as unknown as { href: string }).href)).toContain("return_to=")
    expect(decodeURIComponent(String(window.location.href))).toContain("/confirm-second-factor/?token=abc")
  })
})
