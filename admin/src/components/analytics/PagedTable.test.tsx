import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { PagedTable } from "./PagedTable"

const h = vi.hoisted(() => ({ asked: vi.fn() }))
vi.mock("./useAnalyticsResource", () => ({
  useAnalyticsResource: (_path: string, params: { pageSize: number }) => {
    h.asked(params.pageSize)
    return { data: { Items: Array.from({ length: Math.min(params.pageSize, 40) }, (_, i) => ({ id: String(i) })), Total: 40 }, loading: false, error: undefined, reload: () => {} }
  },
}))

describe("a long table read from the server", () => {
  it("asks for ten rows and, on «show all», for the whole list", () => {
    render(<PagedTable<{ id: string }> short section="tasks" path="table" columns={[{ key: "id", header: "Id", cell: (r) => r.id }]} rowKey={(r) => r.id}
      title="t" ariaLabel="t" emptyMessage="" notFoundMessage="" errorMessage="" searchLabel="s" defaultSort={{ field: "id", direction: "asc" }} />)
    expect(h.asked).toHaveBeenLastCalledWith(10)
    fireEvent.click(screen.getByRole("button", { name: "Показати всі" }))
    expect(h.asked).toHaveBeenLastCalledWith(100)
    expect(screen.queryByRole("button", { name: "Показати всі" })).not.toBeInTheDocument()
  })
})
