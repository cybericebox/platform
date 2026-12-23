import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { apiPost } from "@/api/client"
import { IdentityConfirmDialog } from "./IdentityConfirmDialog"
import { SecondFactorNeededDialog } from "./SecondFactorNeededDialog"

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const ok = (data?: unknown) => json(200, { Status: { Code: 10000 }, Data: data })

describe("the confirmation of the person", () => {
  let confirmed = false
  let factors: Record<string, unknown>
  let refusal = 53801
  const calls: string[] = []
  beforeEach(() => {
    confirmed = false
    refusal = 53801
    factors = { TOTPEnabled: true, Passkeys: 0, HasSecondFactor: true }
    calls.length = 0
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname
      calls.push(`${init.method} ${path}`)
      if (path === "/api/auth/second-factor") return ok(factors)
      if (path === "/api/auth/account") return ok({ HasPassword: true })
      if (path === "/api/auth/step-up") { confirmed = true; return ok() }
      return confirmed ? ok("done") : json(refusal === 53801 ? 401 : 403, { Status: { Code: refusal } })
    }))
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it("asks over any change and sends the same request again after the code", async () => {
    render(<IdentityConfirmDialog />)
    const result = apiPost("/api/anything", { a: 1 })
    const code = await screen.findByLabelText("Код із застосунку")
    // One way to confirm: nothing to choose from.
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    fireEvent.change(code, { target: { value: "123456" } })
    fireEvent.click(screen.getByRole("button", { name: "Підтвердити" }))
    await expect(result).resolves.toBe("done")
    expect(calls.filter((call) => call === "POST /api/anything")).toHaveLength(2)
  })

  it("leaves the caller the refusal when the person gives up", async () => {
    render(<IdentityConfirmDialog />)
    const result = apiPost("/api/anything", {}).catch((error: { code?: number }) => error.code)
    fireEvent.click(await screen.findByRole("button", { name: "Скасувати" }))
    await expect(result).resolves.toBe(53801)
  })

  it("puts the cursor in the code field and forgets what was typed when closed", async () => {
    render(<IdentityConfirmDialog />)
    const first = apiPost("/api/anything", {}).catch(() => {})
    const code = await screen.findByLabelText("Код із застосунку")
    await waitFor(() => expect(code).toHaveFocus())
    fireEvent.change(code, { target: { value: "123" } })
    fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
    await first
    void apiPost("/api/anything", {}).catch(() => {})
    expect(await screen.findByLabelText("Код із застосунку")).toHaveValue("")
  })

  it("sends a passkey to ID in a new tab and goes on once the session is confirmed", async () => {
    factors = { TOTPEnabled: false, Passkeys: 1, HasSecondFactor: true }
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    render(<IdentityConfirmDialog />)
    const result = apiPost("/api/anything", {})
    await screen.findByText("Підтвердження відкриється в новій вкладці.")
    fireEvent.click(screen.getByRole("button", { name: "Підтвердити ключем доступу" }))
    expect(open).toHaveBeenCalledWith(expect.stringContaining("/step-up/?return_to="), "_blank", "noopener")
    // Confirmed over there: the status says so when the person comes back.
    confirmed = true
    factors = { ...factors, StepUpMethod: "passkey", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString() }
    window.dispatchEvent(new Event("focus"))
    await expect(result).resolves.toBe("done")
    expect(calls).not.toContain("POST /api/auth/step-up")
    open.mockRestore()
  })

  it("says that a second factor is missing", async () => {
    refusal = 63817
    render(<SecondFactorNeededDialog />)
    await apiPost("/api/anything", {}).catch(() => {})
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Потрібен другий фактор" })).toBeInTheDocument())
  })
})
