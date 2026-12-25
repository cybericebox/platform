import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, apiDelete, apiPost, STEP_UP_REQUIRED } from "@/api/client"
import { registerIdentityConfirm } from "@/lib/identityConfirm"

const answer = (status: number, code: number, data?: unknown) =>
  new Response(JSON.stringify({ Status: { Code: code }, Data: data }), { status, headers: { "content-type": "application/json" } })
const refused = () => answer(401, STEP_UP_REQUIRED)

describe("a request that needs a confirmation", () => {
  const fetchMock = vi.fn()
  const ask = vi.fn<() => Promise<boolean>>()
  let unregister: () => void
  beforeEach(() => {
    fetchMock.mockReset()
    ask.mockReset()
    vi.stubGlobal("fetch", fetchMock)
    unregister = registerIdentityConfirm(ask)
  })
  afterEach(() => { unregister(); vi.unstubAllGlobals() })

  it("asks and goes on with the same request", async () => {
    ask.mockResolvedValue(true)
    fetchMock.mockResolvedValueOnce(refused()).mockResolvedValueOnce(answer(200, 10000, "done"))
    await expect(apiPost("/api/x", { a: 1 })).resolves.toBe("done")
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0])
  })

  it("gives the refusal to the caller after a cancel, without leaving for sign-in", async () => {
    ask.mockResolvedValue(false)
    fetchMock.mockResolvedValueOnce(refused())
    const error = await apiDelete("/api/x").catch((cause: unknown) => cause)
    expect((error as ApiError).code).toBe(STEP_UP_REQUIRED)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("never asks for the step-up itself", async () => {
    fetchMock.mockResolvedValueOnce(refused())
    await expect(apiPost("/api/auth/step-up", {})).rejects.toBeInstanceOf(ApiError)
    expect(ask).not.toHaveBeenCalled()
  })
})
