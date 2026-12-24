// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/api/client", async (original) => ({ ...await original<typeof import("@/api/client")>(), apiGet: mock.get }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/i18n/useT", () => ({ useT: () => (key: string) => key }))

import { CONFIRM_POLL_MS } from "@/lib/confirmWindow"
import { confirmIdentity } from "@/lib/identityConfirm"
import { CONFIRMED_MS, IdentityConfirmDialog } from "./IdentityConfirmDialog"

const none = { HasSecondFactor: true, TOTPEnabled: true, Passkeys: 1, StepUpMethod: null, StepUpExpiresAt: null }
const fresh = (seconds = 60) => ({ ...none, StepUpMethod: "passkey", StepUpExpiresAt: new Date(Date.now() + seconds * 1000).toISOString() })
const fakeWindow = () => ({ closed: false, opener: window as Window | null, location: { replace: vi.fn() }, focus: vi.fn(), close: vi.fn() })

describe("IdentityConfirmDialog", () => {
  let status: object
  beforeEach(() => { vi.useFakeTimers(); status = none; mock.get.mockReset(); mock.get.mockImplementation(async () => status) })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  const tick = (ms = CONFIRM_POLL_MS) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const ask = async () => {
    let result!: Promise<boolean>
    await act(async () => { result = confirmIdentity() })
    return { result }
  }
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
  const opens = (win: ReturnType<typeof fakeWindow> | null) => vi.spyOn(window, "open").mockReturnValue(win as unknown as Window)

  it("opens the window of the sign-in site, waits, and says yes once the server holds the confirmation", async () => {
    const win = fakeWindow()
    const open = opens(win)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    expect(open).toHaveBeenCalledWith("", "cib-confirm", expect.stringContaining("width=480,height=640"))
    expect(win.opener).toBeNull()
    expect(win.location.replace).toHaveBeenCalledWith(expect.stringContaining("/step-up/?window=1&return_to="))
    expect(screen.getByText("stepUp.windowWaiting")).toBeInTheDocument()
    await tick()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    status = fresh()
    await tick()
    await expect(result).resolves.toBe(true)
    expect(win.close).toHaveBeenCalled()
    await tick(CONFIRMED_MS)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("takes nothing a window says for a confirmation", async () => {
    opens(fakeWindow())
    render(<IdentityConfirmDialog />)
    let answered = false
    const { result } = await ask()
    void result.then(() => { answered = true })
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: { confirmed: true } })) })
    await tick()
    expect(answered).toBe(false)
  })

  it("does not take a confirmation the session had already when the server asked", async () => {
    status = fresh()
    opens(fakeWindow())
    render(<IdentityConfirmDialog />)
    let answered = false
    const { result } = await ask()
    void result.then(() => { answered = true })
    await tick()
    expect(answered).toBe(false)
    status = fresh(300)
    await tick()
    await expect(result).resolves.toBe(true)
  })

  it("offers a button when the browser blocked the window, and opens it from that click", async () => {
    const open = opens(null)
    render(<IdentityConfirmDialog />)
    await ask()
    expect(screen.getByText("stepUp.windowBlocked")).toBeInTheDocument()
    open.mockReturnValue(fakeWindow() as unknown as Window)
    press("stepUp.submit")
    expect(open).toHaveBeenCalledTimes(2)
    expect(screen.getByText("stepUp.windowWaiting")).toBeInTheDocument()
  })

  it("says that the window was closed, opens it again, and still hears of a confirmation", async () => {
    const win = fakeWindow()
    const open = opens(win)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    win.closed = true
    await tick()
    expect(screen.getByText("stepUp.windowClosed")).toBeInTheDocument()
    open.mockReturnValue(fakeWindow() as unknown as Window)
    press("stepUp.windowAgain")
    expect(open).toHaveBeenCalledTimes(2)
    status = fresh()
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await expect(result).resolves.toBe(true)
  })

  it("a cancel says no, closes the window and stops asking the server", async () => {
    const win = fakeWindow()
    opens(win)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    press("confirm.cancel")
    await expect(result).resolves.toBe(false)
    expect(win.close).toHaveBeenCalled()
    const asked = mock.get.mock.calls.length
    await tick()
    expect(mock.get).toHaveBeenCalledTimes(asked)
  })
})
