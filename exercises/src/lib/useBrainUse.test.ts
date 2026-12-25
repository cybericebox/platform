import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ identity: "u1:0" as string | undefined }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ identity: h.identity }) }))
vi.mock("@/api/client", () => ({ apiGet: vi.fn() }))

import { apiGet } from "@/api/client"
import { useBrainUse } from "./useBrainUse"

function serve(rights: { Active?: string[]; Inactive?: string[] } | null, connected = true) {
  vi.mocked(apiGet).mockImplementation((async (path: string) => path === "/api/access/me" ? { All: rights } : { Connected: connected }) as typeof apiGet)
}

beforeEach(() => {
  vi.clearAllMocks()
  h.identity = "u1:0"
})

describe("useBrainUse", () => {
  it.each(["Active", "Inactive"] as const)("is true when the right is held (%s) and Cyber Brain is connected", async (list) => {
    serve({ [list]: ["brain.use"] })
    const { result } = renderHook(() => useBrainUse())
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).toBe(true))
  })

  it("is false without the right, and then does not ask whether it is connected", async () => {
    serve({ Active: ["exercises.read"] })
    const { result } = renderHook(() => useBrainUse())
    await waitFor(() => expect(result.current).toBe(false))
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it("is false when Cyber Brain is not connected", async () => {
    serve({ Active: ["brain.use"] }, false)
    const { result } = renderHook(() => useBrainUse())
    await waitFor(() => expect(result.current).toBe(false))
  })

  it("is false when the rights cannot be read", async () => {
    vi.mocked(apiGet).mockRejectedValue(new Error("offline"))
    const { result } = renderHook(() => useBrainUse())
    await waitFor(() => expect(result.current).toBe(false))
  })

  it("is not known before the account is, and starts over for another account", async () => {
    h.identity = undefined
    serve({ Active: ["brain.use"] })
    const { result, rerender } = renderHook(() => useBrainUse())
    expect(result.current).toBeNull()
    expect(apiGet).not.toHaveBeenCalled()
    h.identity = "u1:0"
    rerender()
    await waitFor(() => expect(result.current).toBe(true))
    h.identity = "u2:0"
    rerender()
    expect(result.current).toBeNull()
  })
})
