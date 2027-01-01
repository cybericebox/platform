// @vitest-environment jsdom
// A reset link that turns out to be used or expired is said as a state with a way to a new one, not as an error of the form.
import { act } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post }))
vi.mock("@/lib/useGuestOnly", () => ({ useGuestOnly: () => {} }))
vi.mock("@/lib/passwordPolicy", async (orig) => ({ ...(await orig<typeof import("@/lib/passwordPolicy")>()), usePasswordPolicy: () => ({ MinLength: 1, MaxLength: 64, MinCapitalLetters: 0, MinSmallLetters: 0, MinDigits: 0, MinSpecialCharacters: 0, SpecialCharacters: "" }) }))
vi.mock("next/navigation", () => ({ usePathname: () => "/reset-password/", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }))

import { ApiError } from "@/api/client"
import { ResetPasswordScreen } from "./ResetPasswordScreen"

beforeEach(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  window.history.replaceState(null, "", "/reset-password/?token=abc")
})
afterEach(() => { cleanup(); post.mockReset(); sessionStorage.clear() })

async function send(failure: unknown) {
  post.mockRejectedValue(failure)
  const { container } = render(<ResetPasswordScreen />)
  for (const field of container.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')) fireEvent.change(field, { target: { value: "Str0ng-pass-word!" } })
  await act(async () => { fireEvent.submit(container.querySelector("form")!) })
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  return container
}

it.each([20501, 20502])("a dead link (%i) takes the place of the form", async (code) => {
  const container = await send(new ApiError(400, null, "", undefined, code))
  await vi.waitFor(() => expect(container.querySelector('[data-state-picture="deadlink"]')).not.toBeNull())
  expect(container.querySelector("form")).toBeNull()
  // the panel does not ask for a new password any more
  expect(container.querySelector("aside h2")?.textContent).toMatch(/^Платформа практичної\sкібербезпеки$/)
  expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Посилання вже не\sдіє/)
  expect(container.querySelector('a[href="/forgot-password"]')).not.toBeNull()
})

it("any other failure keeps the form", async () => {
  const container = await send(new ApiError(503, null))
  expect(container.querySelector("form")).not.toBeNull()
  expect(container.querySelector("aside h2")?.textContent).toMatch(/^Встановіть\sновий\sпароль$/)
  expect(container.querySelector("[data-state-picture]")).toBeNull()
})
