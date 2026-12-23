// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock("@/api/client", async (original) => ({ ...await original<typeof import("@/api/client")>(), apiGet: mock.get, apiPost: mock.post }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import { confirmIdentity } from "@/lib/identityConfirm"
import { IdentityConfirmDialog } from "./IdentityConfirmDialog"

const none = { HasSecondFactor: false, TOTPEnabled: false, Passkeys: 0, StepUpMethod: null, StepUpExpiresAt: null }
const answers = (status: object, hasPassword = true) => mock.get.mockImplementation(async (path: string) => path === "/api/auth/account" ? { HasPassword: hasPassword } : status)
const ask = async () => {
  let result!: Promise<boolean>
  await act(async () => { result = confirmIdentity() })
  return { result }
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

describe("IdentityConfirmDialog", () => {
  beforeEach(() => { mock.get.mockReset(); mock.post.mockReset(); mock.post.mockResolvedValue(undefined) })
  afterEach(() => vi.restoreAllMocks())

  it("confirms with the password of an account without a factor", async () => {
    answers(none)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    fireEvent.change(await screen.findByLabelText("stepUp.password"), { target: { value: "secret" } })
    press("stepUp.submit")
    await expect(result).resolves.toBe(true)
    expect(mock.post).toHaveBeenCalledWith("/api/auth/step-up", { Method: "password", Password: "secret" })
  })

  it("confirms with an authenticator code", async () => {
    answers({ ...none, HasSecondFactor: true, TOTPEnabled: true })
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    fireEvent.change(await screen.findByLabelText("stepUp.code"), { target: { value: "12 34 56" } })
    press("stepUp.submit")
    await expect(result).resolves.toBe(true)
    expect(mock.post).toHaveBeenCalledWith("/api/auth/step-up", { Method: "totp", Code: "123456" })
  })

  it("sends the passkey to the sign-in site and goes on once the session is confirmed", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    const status = { ...none, HasSecondFactor: true, Passkeys: 1 }
    answers(status)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    await screen.findByText("stepUp.passkeyHint")
    press("stepUp.submitPasskey")
    expect(open).toHaveBeenCalledWith(expect.stringContaining("/step-up/?return_to="), "_blank", "noopener")
    answers({ ...status, StepUpMethod: "passkey", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() })
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await expect(result).resolves.toBe(true)
    await waitFor(() => expect(screen.queryByText("stepUp.passkeyHint")).not.toBeInTheDocument())
    expect(mock.post).not.toHaveBeenCalled()
  })

  it("a cancel says no", async () => {
    answers(none)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    await screen.findByLabelText("stepUp.password")
    press("confirm.cancel")
    await expect(result).resolves.toBe(false)
  })
})
