import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/api/client"
import { buildSolveCheck } from "@/dev/fixtures/solveCheck"
import type { SolveView } from "@/api/exercises/solveCheck"
import { useSolveCheck } from "./useSolveCheck"

const h = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), left: vi.fn(),
  signal: null as null | { changed: () => void; live?: (live: boolean) => void },
}))
vi.mock("@/api/client", async (original) => ({ ...(await original<object>()), apiGet: h.get, apiPost: h.post }))
vi.mock("@ui/signals/account", () => ({ accountSignals: () => ({ watch: (name: string, listener: typeof h.signal) => { expect(name).toBe("checks"); h.signal = listener; return h.left } }), signalsSignedOut: () => {} }))

beforeEach(() => { vi.clearAllMocks(); h.signal = null })
afterEach(() => vi.useRealTimers())

describe("useSolveCheck", () => {
  it("asks for nothing without a module and watches only a check that goes on", async () => {
    const { result, rerender } = renderHook(({ id }: { id: string | null }) => useSolveCheck(id), { initialProps: { id: null as string | null } })
    expect(h.get).not.toHaveBeenCalled()
    h.get.mockResolvedValue(buildSolveCheck("done"))
    rerender({ id: "m1" })
    await waitFor(() => expect(result.current.view?.Check?.State).toBe("finished"))
    expect(h.get).toHaveBeenCalledWith("/api/exercises/m1/solve-check")
    expect(h.signal).toBeNull()
  })

  it("reads again when a signal says so, until the check is over", async () => {
    h.get.mockResolvedValue(buildSolveCheck("running"))
    const { result } = renderHook(() => useSolveCheck("m1"))
    await waitFor(() => expect(h.signal).not.toBeNull())
    h.get.mockResolvedValue(buildSolveCheck("done"))
    act(() => h.signal!.changed())
    await waitFor(() => expect(result.current.view?.Check?.State).toBe("finished"))
    expect(h.left).toHaveBeenCalled()
  })

  it("asks by its own clock while no signal is live", async () => {
    vi.useFakeTimers()
    h.get.mockResolvedValue(buildSolveCheck("running"))
    renderHook(() => useSolveCheck("m1"))
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(h.get).toHaveBeenCalledTimes(2)
    act(() => h.signal!.live!(true))
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(h.get).toHaveBeenCalledTimes(2)
  })

  it("does not let an answer that was on its way hide a start", async () => {
    h.get.mockResolvedValueOnce(buildSolveCheck("none"))
    const { result } = renderHook(() => useSolveCheck("m1"))
    await waitFor(() => expect(result.current.view).not.toBeNull())
    let late: (view: SolveView) => void = () => {}
    h.get.mockReturnValueOnce(new Promise((resolve) => { late = resolve }))
    act(() => result.current.retry())
    h.post.mockResolvedValue(buildSolveCheck("starting"))
    await act(() => result.current.start({ versionId: "v1", variantId: "a1", sessionId: "chat", tasks: ["One"] }))
    expect(h.post).toHaveBeenCalledWith("/api/exercises/m1/solve-check", { VersionID: "v1", VariantID: "a1", SessionID: "chat", Tasks: ["One"] })
    await act(async () => late(buildSolveCheck("none")))
    expect(result.current.view?.Check?.State).toBe("starting")
  })

  it("shows nothing to who may not see it, and a real failure as one", async () => {
    h.get.mockRejectedValue(new ApiError(403, null))
    const { result } = renderHook(() => useSolveCheck("m1"))
    await waitFor(() => expect(h.get).toHaveBeenCalled())
    expect(result.current.failed).toBeNull()
    h.get.mockRejectedValue(new ApiError(500, null))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.failed).toBeInstanceOf(ApiError))
  })
})
