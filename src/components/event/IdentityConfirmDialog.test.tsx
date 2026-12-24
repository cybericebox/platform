// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mock = { get: vi.fn() }
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("./EventLoading", () => ({ EventLoading: ({ message }: { message?: string }) => <div>{message}</div> }))

import { confirmable } from "@/api/stepUp"
import { CONFIRM_POLL_MS, CONFIRM_UNSEEN_MS } from "@/lib/confirmWindow"
import { confirmIdentity } from "@/lib/identityConfirm"
import { CONFIRMED_MS, IdentityConfirmDialog } from "./IdentityConfirmDialog"

const none = { HasSecondFactor: true, TOTPEnabled: true, Passkeys: 1, StepUpMethod: null, StepUpExpiresAt: null }
const fresh = (seconds = 60) => ({ ...none, StepUpMethod: "passkey", StepUpExpiresAt: new Date(Date.now() + seconds * 1000).toISOString() })
const fakeWindow = () => ({ closed: false, opener: window as Window | null, location: { replace: vi.fn() }, focus: vi.fn(), close: vi.fn() })

describe("IdentityConfirmDialog", () => {
  let status: object
  beforeEach(() => {
    vi.useFakeTimers(); status = none; mock.get.mockReset(); mock.get.mockImplementation(async () => status)
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ Data: await mock.get() }), { headers: { "content-type": "application/json" } })))
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const tick = (ms = CONFIRM_POLL_MS) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const ask = async () => {
    let result!: Promise<boolean>
    await act(async () => { result = confirmIdentity() })
    return { result }
  }
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name, hidden: true }))
  const opens = (win: ReturnType<typeof fakeWindow> | null) => vi.spyOn(window, "open").mockReturnValue(win as unknown as Window)

  it("opens the window of the sign-in site, waits, and says yes once the server holds the confirmation", async () => {
    const win = fakeWindow()
    const open = opens(win)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    expect(open).toHaveBeenCalledWith("", expect.stringMatching(/^cib-confirm-/), expect.stringContaining("width=480,height=640"))
    expect(win.opener).toBeNull()
    expect(win.location.replace).toHaveBeenCalledWith(expect.stringContaining("/step-up/?window=1&return_to="))
    expect(screen.getByText("stepUp.windowWaiting")).toBeTruthy()
    await tick()
    expect(screen.getByRole("alertdialog", { hidden: true })).toBeTruthy()
    status = fresh()
    await tick()
    await expect(result).resolves.toBe(true)
    expect(win.close).toHaveBeenCalled()
    await tick(CONFIRMED_MS)
    expect(screen.queryByText("stepUp.title")).toBeNull()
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

  it("gives every wait its own window and closes the earlier one", async () => {
    const first = fakeWindow(), second = fakeWindow()
    const open = opens(first)
    render(<IdentityConfirmDialog />)
    await ask()
    press("common.cancel")
    await act(async () => {})
    expect(first.close).toHaveBeenCalled()
    open.mockReturnValue(second as unknown as Window)
    await ask()
    expect(open.mock.calls[1][1]).not.toBe(open.mock.calls[0][1])
    expect(second.location.replace).toHaveBeenCalled()
  })

  it("Open full screen closes the small window and opens the same page as a plain tab", async () => {
    const small = fakeWindow(), tab = fakeWindow()
    const open = opens(small)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    open.mockReturnValue(tab as unknown as Window)
    press("stepUp.windowFullScreen")
    expect(small.close).toHaveBeenCalled()
    expect(open.mock.calls[1][2]).toBeUndefined()
    expect(open.mock.calls[1][1]).not.toBe(open.mock.calls[0][1])
    expect(tab.location.replace).toHaveBeenCalledWith(small.location.replace.mock.calls[0][0])
    status = fresh()
    await tick()
    await expect(result).resolves.toBe(true)
  })

  it("says that the window did not appear while this page keeps the focus, and opens nothing by itself", async () => {
    const open = opens(fakeWindow())
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
    render(<IdentityConfirmDialog />)
    await ask()
    await tick(CONFIRM_UNSEEN_MS)
    expect(screen.getByText("stepUp.windowUnseen")).toBeTruthy()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("says nothing of the kind when the focus left for the window", async () => {
    opens(fakeWindow())
    vi.spyOn(document, "hasFocus").mockReturnValue(false)
    render(<IdentityConfirmDialog />)
    await ask()
    await tick(CONFIRM_UNSEEN_MS)
    expect(screen.queryByText("stepUp.windowUnseen")).toBeNull()
  })

  it("offers only the button when the browser blocked the window, then a link if the tab is blocked too", async () => {
    const open = opens(null)
    render(<IdentityConfirmDialog />)
    await ask()
    expect(screen.getByText("stepUp.windowBlocked")).toBeTruthy()
    expect(screen.queryByText("stepUp.windowWaiting")).toBeNull()
    press("stepUp.windowFullScreen")
    expect(open).toHaveBeenCalledTimes(2)
    const link = screen.getByText("stepUp.windowLink")
    expect(link.getAttribute("href")).toContain("/step-up/?window=1&return_to=")
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noopener")
  })

  it("says that the window was closed, opens a tab, and still hears of a confirmation", async () => {
    const win = fakeWindow()
    const open = opens(win)
    render(<IdentityConfirmDialog />)
    const { result } = await ask()
    win.closed = true
    await tick()
    expect(screen.getByText("stepUp.windowClosed")).toBeTruthy()
    open.mockReturnValue(fakeWindow() as unknown as Window)
    press("stepUp.windowFullScreen")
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
    press("common.cancel")
    await expect(result).resolves.toBe(false)
    expect(win.close).toHaveBeenCalled()
    const asked = mock.get.mock.calls.length
    await tick()
    expect(mock.get).toHaveBeenCalledTimes(asked)
  })

  it("sends the refused request once more after the confirmation, and once only", async () => {
    opens(fakeWindow())
    render(<IdentityConfirmDialog />)
    const refused = () => new Response(JSON.stringify({ Status: { Code: 53801 } }), { status: 401, headers: { "content-type": "application/json" } })
    const send = vi.fn().mockResolvedValueOnce(refused()).mockResolvedValueOnce(new Response("{}"))
    let answer!: Promise<Response>
    await act(async () => { answer = confirmable(send) })
    status = fresh()
    await tick()
    expect((await answer).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(2)
  })
})
