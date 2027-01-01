// @vitest-environment jsdom
// The email change is confirmed by the owner's click, not on page load: a mail scanner that opens the link with JS
// must not confirm it first.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post }))
const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ usePathname: () => "/confirm-email/", useRouter: () => ({ replace }) }))

import { ApiError } from "@/api/client"
import ConfirmEmailPage from "./page"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("/confirm-email", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    window.history.replaceState(null, "", "/confirm-email/?token=abc")
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    post.mockReset()
    sessionStorage.clear()
  })

  it("sends nothing on load and confirms on the button", async () => {
    post.mockResolvedValue(undefined)
    await act(async () => { root.render(<ConfirmEmailPage />) })
    expect(post).not.toHaveBeenCalled()
    // the token left the address
    expect(replace).toHaveBeenCalledWith("/confirm-email/", { scroll: false })
    const confirm = host.querySelector<HTMLButtonElement>("button")!
    expect(confirm.querySelector(".ib-btn__face:not([aria-hidden])")?.textContent).toBe("Підтвердити нову адресу")
    await act(async () => { confirm.click() })
    expect(post).toHaveBeenCalledWith("/api/auth/account/email/confirm", { Code: "abc" }, undefined, { required: false })
    expect(host.textContent).toContain("Адресу електронної пошти змінено")
  })

  it.each([
    ["a used link", new ApiError(400, null, "", undefined, 20501), "deadlink"],
    ["an expired link", new ApiError(400, null, "", undefined, 20502), "deadlink"],
    ["an answer that is not about the link", new ApiError(503, null), "torn"],
    ["a broken network", new TypeError("Failed to fetch"), "torn"],
  ])("shows its picture for %s", async (_name, failure, picture) => {
    post.mockRejectedValue(failure)
    await act(async () => { root.render(<ConfirmEmailPage />) })
    await act(async () => { host.querySelector<HTMLButtonElement>("button")!.click() })
    expect(host.querySelector("[data-state-picture]")?.getAttribute("data-state-picture")).toBe(picture)
  })

  it("shows the dead link when the address has no token", async () => {
    window.history.replaceState(null, "", "/confirm-email/")
    await act(async () => { root.render(<ConfirmEmailPage />) })
    expect(host.querySelector("[data-state-picture]")?.getAttribute("data-state-picture")).toBe("deadlink")
  })
})
