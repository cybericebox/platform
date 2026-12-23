// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { apiDelete, apiPost, ApiError } from "./client"

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const stepUpRequired = () => json(401, { Status: { Code: 53801, Message: "Confirm it is you to continue" } })
const ok = (data?: unknown) => json(200, { Status: { Code: 10000 }, Data: data })

describe("an action that needs a confirmation", () => {
  const replace = vi.fn()
  const ask = vi.fn<() => Promise<boolean>>()
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
  let unregister: () => void
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal("location", { ...window.location, replace, origin: "http://localhost", href: "http://localhost/profile/" })
    vi.stubGlobal("fetch", fetchMock)
    unregister = registerIdentityConfirm(ask)
  })
  afterEach(() => { unregister(); vi.unstubAllGlobals() })

  it("goes again with the same method and body after a yes", async () => {
    ask.mockResolvedValue(true)
    fetchMock.mockResolvedValueOnce(stepUpRequired()).mockResolvedValueOnce(ok({ ID: "k1" }))
    await expect(apiDelete("/api/auth/passkeys/k1", undefined, undefined, { CurrentPassword: "p" })).resolves.toEqual({ ID: "k1" })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0])
    expect(replace).not.toHaveBeenCalled()
  })

  it("builds the body of the repeat anew when it holds a single-use value", async () => {
    ask.mockResolvedValue(true)
    fetchMock.mockResolvedValueOnce(stepUpRequired()).mockResolvedValueOnce(ok())
    await apiPost("/api/x", { Token: "first" }, undefined, { freshBody: async () => ({ Token: "second" }) })
    expect(fetchMock.mock.calls.map(([, init]) => init?.body)).toEqual([JSON.stringify({ Token: "first" }), JSON.stringify({ Token: "second" })])
  })

  it("gives the caller the refusal itself after a cancel", async () => {
    ask.mockResolvedValue(false)
    fetchMock.mockResolvedValue(stepUpRequired())
    const err = await apiPost("/api/x", {}).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe(53801)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(replace).not.toHaveBeenCalled()
  })

  it("asks once: a second refusal is thrown, no loop", async () => {
    ask.mockResolvedValue(true)
    fetchMock.mockImplementation(async () => stepUpRequired())
    await expect(apiPost("/api/x", {})).rejects.toMatchObject({ code: 53801 })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("never asks for the confirmation itself", async () => {
    fetchMock.mockImplementation(async () => stepUpRequired())
    await expect(apiPost("/api/auth/step-up", {})).rejects.toMatchObject({ code: 53801 })
    await expect(apiPost("/api/auth/step-up/passkey/begin", {})).rejects.toMatchObject({ code: 53801 })
    expect(ask).not.toHaveBeenCalled()
  })

  it("requests refused together share one question and all go again", async () => {
    let answer!: (yes: boolean) => void
    ask.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve }))
    fetchMock.mockResolvedValueOnce(stepUpRequired()).mockResolvedValueOnce(stepUpRequired()).mockImplementation(async () => ok("done"))
    const both = Promise.all([apiPost("/api/a", {}), apiPost("/api/b", {})])
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve, 10))
    answer(true)
    await expect(both).resolves.toEqual(["done", "done"])
    expect(ask).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
