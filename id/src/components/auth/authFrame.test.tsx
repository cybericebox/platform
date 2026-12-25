// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const path = vi.hoisted(() => ({ value: "/sign-in/" }))
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiGet: vi.fn(async () => ({})) }))
vi.mock("@/lib/useUrlParams", () => ({ useUrlParams: () => new URLSearchParams() }))
vi.mock("@/lib/useGuestOnly", () => ({ useGuestOnly: () => false }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => path.value }))

import { AuthFrame } from "./AuthFrame"
import { ForgotPasswordScreen } from "./ForgotPasswordScreen"
import { SignInScreen } from "./SignInScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("the layout of the entry pages", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    path.value = "/sign-in/"
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove() })

  const email = () => host.querySelector<HTMLInputElement>('input[type="email"]')!

  it("stays from sign-in to password recovery, and the typed address goes along", async () => {
    await act(async () => { root.render(<AuthFrame><SignInScreen /></AuthFrame>) })
    const main = host.querySelector("main")
    const aside = host.querySelector("aside")
    expect(host.querySelectorAll("main")).toHaveLength(1)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(email(), "olena@example.com")
      email().dispatchEvent(new Event("input", { bubbles: true }))
    })

    path.value = "/forgot-password/"
    await act(async () => { root.render(<AuthFrame><ForgotPasswordScreen /></AuthFrame>) })
    expect(host.querySelector("main")).toBe(main)
    expect(host.querySelector("aside")).toBe(aside)
    expect(email().value).toBe("olena@example.com")
  })
})
