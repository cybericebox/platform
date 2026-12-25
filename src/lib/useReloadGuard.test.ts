import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { allowUnload, isReloadKey, useReloadGuard } from "./useReloadGuard"

const reload = vi.fn()
const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init })
  act(() => { document.body.dispatchEvent(event) })
  return event.defaultPrevented
}
const unload = () => {
  const event = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("location", { reload })
})

afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  reload.mockReset()
})

describe("isReloadKey", () => {
  it.each([
    [{ key: "r", metaKey: true }, true],
    [{ key: "r", ctrlKey: true }, true],
    [{ key: "к", code: "KeyR", metaKey: true }, true],
    [{ key: "F5" }, true],
    [{ key: "R", metaKey: true, shiftKey: true }, false],
    [{ key: "F5", shiftKey: true }, false],
    [{ key: "F5", ctrlKey: true }, false],
    [{ key: "r", metaKey: true, altKey: true }, false],
    [{ key: "r" }, false],
    [{ key: "p", code: "KeyR", metaKey: true }, false],
    [{ key: "w", code: "KeyW", metaKey: true }, false],
  ])("%o", (init, expected) => {
    expect(isReloadKey(new KeyboardEvent("keydown", init))).toBe(expected)
  })
})

describe("useReloadGuard", () => {
  it("leaves the reload alone when nothing would be lost", () => {
    const { result } = renderHook(() => useReloadGuard({ loses: () => false }))
    expect(press({ key: "r", metaKey: true })).toBe(false)
    expect(unload()).toBe(false)
    expect(result.current.asking).toBe(false)
  })

  it.each([{ key: "r", metaKey: true }, { key: "r", ctrlKey: true }, { key: "F5" }])("asks for %o, cancels and confirms", (keys) => {
    const { result } = renderHook(() => useReloadGuard({ loses: () => true }))
    expect(press(keys)).toBe(true)
    expect(result.current.asking).toBe(true)
    act(() => result.current.cancel())
    expect(result.current.asking).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    press(keys)
    act(() => result.current.confirm())
    expect(reload).toHaveBeenCalledOnce()
    expect(unload()).toBe(false)
  })

  it("does not take Shift+reload and keeps the browser's prompt for its own button", () => {
    const { result } = renderHook(() => useReloadGuard({ loses: () => true }))
    expect(press({ key: "R", metaKey: true, shiftKey: true })).toBe(false)
    expect(result.current.asking).toBe(false)
    expect(unload()).toBe(true)
  })

  it.each([[false, 1, false], [true, 0, true]])("asks again after settling (still loses: %s)", async (still, reloads, asking) => {
    let calls = 0
    const settle = vi.fn(async () => {})
    const { result } = renderHook(() => useReloadGuard({ loses: () => calls++ === 0 || still, settle }))
    press({ key: "F5" })
    await act(async () => {})
    expect(settle).toHaveBeenCalled()
    expect(reload).toHaveBeenCalledTimes(reloads)
    expect(result.current.asking).toBe(asking)
  })

  it("lets a confirmed exit through for a moment only", () => {
    renderHook(() => useReloadGuard({ loses: () => true }))
    allowUnload()
    expect(unload()).toBe(false)
    vi.advanceTimersByTime(2000)
    expect(unload()).toBe(true)
  })
})
