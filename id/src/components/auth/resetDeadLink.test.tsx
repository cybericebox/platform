// @vitest-environment jsdom
// A reset link that turns out to be used or expired is said as a state with a way to a new one, not as an error of the form.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post }))
vi.mock("@/lib/useGuestOnly", () => ({ useGuestOnly: () => {} }))
vi.mock("@/lib/passwordPolicy", async (orig) => ({ ...(await orig<typeof import("@/lib/passwordPolicy")>()), usePasswordPolicy: () => ({ MinLength: 1, MaxLength: 64, MinCapitalLetters: 0, MinSmallLetters: 0, MinDigits: 0, MinSpecialCharacters: 0, SpecialCharacters: "" }) }))
vi.mock("next/navigation", () => ({ usePathname: () => "/reset-password/", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }))

import { ApiError } from "@/api/client"
import { ResetPasswordScreen } from "./ResetPasswordScreen"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  window.history.replaceState(null, "", "/reset-password/?token=abc")
  container = document.body.appendChild(document.createElement("div"))
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove(); post.mockReset(); sessionStorage.clear() })

async function send(failure: unknown) {
  post.mockRejectedValue(failure)
  await act(async () => { root.render(<ResetPasswordScreen />) })
  await act(async () => {
    for (const field of container.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Str0ng-pass-word!")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    }
  })
  await act(async () => { container.querySelector("form")!.requestSubmit() })
  // the validation of the form is asynchronous
  await act(async () => { await vi.waitFor(() => expect(post).toHaveBeenCalled()) })
}

it.each([20501, 20502])("a dead link (%i) takes the place of the form", async (code) => {
  await send(new ApiError(400, null, "", undefined, code))
  expect(container.querySelector('[data-state-picture="deadlink"]')).not.toBeNull()
  expect(container.querySelector("form")).toBeNull()
  // the panel does not ask for a new password any more
  expect(container.querySelector("aside h2")?.textContent).toMatch(/^Платформа практичної\sкібербезпеки$/)
  expect(container.querySelector("h1")?.textContent).toMatch(/Посилання вже не\sдіє/)
  expect(container.querySelector('a[href="/forgot-password"]')).not.toBeNull()
})

it("any other failure keeps the form", async () => {
  await send(new ApiError(503, null))
  expect(container.querySelector("form")).not.toBeNull()
  expect(container.querySelector("aside h2")?.textContent).toMatch(/^Встановіть\sновий\sпароль$/)
  expect(container.querySelector("[data-state-picture]")).toBeNull()
})
