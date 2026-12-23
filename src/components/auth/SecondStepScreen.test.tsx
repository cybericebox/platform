// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
const get = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post, apiGet: get }))
const search = vi.hoisted(() => ({ value: "" }))
vi.mock("@/lib/useUrlParams", () => ({ useUrlParams: () => new URLSearchParams(search.value) }))

import { ApiError } from "@/api/client"
import { SecondStepScreen } from "./SecondStepScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TARGET = "https://admin.cybericebox.local/"

describe("SecondStepScreen", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  const assign = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    search.value = ""
    // the first read is the second step, the next one the enrolment check after the sign-in
    get.mockImplementation(async (path: string) => (path.endsWith("second-step") ? { TOTP: true, Passkey: false } : {}))
    vi.stubGlobal("location", { ...window.location, assign, href: "https://id.cybericebox.local/sign-in/second-step/" })
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

  const render = async () => {
    await act(async () => { root.render(<SecondStepScreen />) })
    await act(async () => {})
  }
  const submit = async (value: string) => {
    const input = host.querySelector<HTMLInputElement>('input[name="Code"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await act(async () => { host.querySelector("form")!.requestSubmit() })
    await act(async () => {})
    await act(async () => {})
  }
  const press = async (text: string) => {
    await act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!.click() })
  }

  it("finishes with the authenticator code", async () => {
    await render()
    post.mockResolvedValueOnce({ RedirectURL: TARGET })
    await submit("123456")
    expect(post).toHaveBeenCalledWith("/api/auth/sign-in/second-step/totp", { Code: "123456" }, undefined, { required: false })
    expect(assign).toHaveBeenCalledWith(TARGET)
  })

  it("takes a recovery code on the same screen", async () => {
    await render()
    await press("Введіть код відновлення")
    post.mockResolvedValueOnce({ RedirectURL: TARGET })
    await submit("aaaa-bbbb-cccc")
    expect(post).toHaveBeenCalledWith("/api/auth/sign-in/second-step/recovery", { Code: "AAAA-BBBB-CCCC" }, undefined, { required: false })
    expect(assign).toHaveBeenCalledWith(TARGET)
  })

  it("a wrong code stays beside its field", async () => {
    await render()
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 23808))
    await submit("000000")
    expect(host.querySelector('input[name="Code"]')!.getAttribute("aria-invalid")).toBe("true")
    expect(assign).not.toHaveBeenCalled()
  })

  it.each([[23808, "Код не підійшов"], [23802, "Неправильний код застосунку-автентифікатора"], [23811, "Цей код уже використано, дочекайтеся наступного"]])("answer %i about the authenticator code stays beside its field", async (status, text) => {
    await render()
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, status))
    await submit("000000")
    const input = host.querySelector('input[name="Code"]')!
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(host.querySelector("#second-step-code-error")!.textContent).toBe(text)
  })

  it("a rejected recovery code keeps its own words", async () => {
    await render()
    await press("Введіть код відновлення")
    post.mockRejectedValueOnce(new ApiError(400, null, undefined, undefined, 53807))
    await submit("aaaa-bbbb-cccc")
    expect(host.querySelector("#second-step-code-error")!.textContent).toBe("Не вдалося увійти за кодом відновлення")
  })

  it("an expired second step sends the person to sign in again", async () => {
    search.value = "return_to=https%3A%2F%2Fadmin.cybericebox.local%2F"
    get.mockRejectedValueOnce(new ApiError(401, null, undefined, undefined, 50449))
    await render()
    expect(host.querySelector("form")).toBeNull()
    expect(host.querySelector('a[href^="/sign-in?return_to="]')).not.toBeNull()
  })
})
