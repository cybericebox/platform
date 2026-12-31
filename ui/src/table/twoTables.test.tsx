import { act, render, screen, fireEvent } from "@testing-library/react"
import { useSyncExternalStore } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useIndexList } from "./useIndexList"

// The router as the pages see it: a change of the address reaches every reader of it.
const readers = new Set<() => void>()
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore((read) => { readers.add(read); return () => readers.delete(read) }, () => window.location.search)),
}))

const COLUMNS = [{ key: "name", width: 100 }]
const fetchFirst = vi.fn(async () => ({ Items: [], Total: 0 }))
const fetchSecond = vi.fn(async () => ({ Items: [], Total: 0 }))

function Table({ name, prefix, fetch }: { name: string; prefix?: string; fetch: typeof fetchFirst }) {
  const list = useIndexList<{ id: string }>({ table: `test.${name}`, urlPrefix: prefix, columns: COLUMNS, identity: "name", defs: [], defaultSort: { key: "name", dir: "asc" }, fetch, rowId: (row) => row.id })
  return <input aria-label={name} value={list.search} onChange={(event) => list.setSearch(event.target.value)} />
}

describe("two tables on one page", () => {
  const replace = window.history.replaceState.bind(window.history)
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(window.history, "replaceState").mockImplementation((...args) => { replace(...args); readers.forEach((read) => read()) })
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); replace(null, "", "/") })

  it("a search in one leaves the other alone, and nothing keeps being written", async () => {
    render(<><Table name="first" fetch={fetchFirst} /><Table name="second" prefix="second." fetch={fetchSecond} /></>)
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    fireEvent.change(screen.getByLabelText("second"), { target: { value: "abc" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    fireEvent.change(screen.getByLabelText("first"), { target: { value: "xy" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    const writes = vi.mocked(window.history.replaceState).mock.calls.length
    const reads = [fetchFirst.mock.calls.length, fetchSecond.mock.calls.length]
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })

    expect(window.location.search).toBe("?second.q=abc&q=xy")
    expect((screen.getByLabelText("second") as HTMLInputElement).value).toBe("abc")
    expect(vi.mocked(window.history.replaceState).mock.calls.length).toBe(writes)
    expect([fetchFirst.mock.calls.length, fetchSecond.mock.calls.length]).toEqual(reads)
    expect(reads).toEqual([2, 2])
  })
})
