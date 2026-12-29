import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { TablePagination } from "./table-pagination"

describe("TablePagination", () => {
  it.each([
    ["no rows", 0],
    ["one page", 3],
  ])("says no page and offers no page buttons with %s", (_name, total) => {
    render(<TablePagination page={1} pageSize={25} total={total} onPage={vi.fn()} onPageSize={vi.fn()} />)
    expect(screen.getByText(`Усього: ${total}`)).toBeInTheDocument()
    expect(screen.queryByText(/^Сторінка/)).toBeNull()
    expect(screen.getByRole("button", { name: "На сторінці" })).toBeEnabled()
    expect(screen.queryByRole("button", { name: "Назад" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Далі" })).toBeNull()
  })

  it.each([
    ["the first of many pages", 1, "1 з 4", false, true],
    ["the last of many pages", 4, "4 з 4", true, false],
  ])("is complete on %s", (_name, page, of, back, forward) => {
    render(<TablePagination page={page} pageSize={25} total={80} onPage={vi.fn()} onPageSize={vi.fn()} />)
    expect(screen.getByText(`Сторінка ${of}`)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Назад" }).hasAttribute("disabled")).toBe(!back)
    expect(screen.getByRole("button", { name: "Далі" }).hasAttribute("disabled")).toBe(!forward)
  })

  it("sits right under the table: it is never pushed to the bottom of the block", () => {
    const { container } = render(<TablePagination page={2} pageSize={25} total={80} onPage={vi.fn()} onPageSize={vi.fn()} />)
    expect(container.firstElementChild).not.toHaveClass("mt-auto")
    expect(screen.getByRole("button", { name: "Назад" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Далі" })).toBeEnabled()
  })

  it("claims no number while the rows are not here", () => {
    render(<TablePagination page={1} pageSize={50} total={0} unknown onPage={vi.fn()} onPageSize={vi.fn()} />)
    expect(screen.getByText("Усього: —")).toBeInTheDocument()
    expect(screen.queryByText(/^Сторінка/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Назад" })).toBeNull()
  })

  it("has no page numbers over a journal read by cursors, and no total the server did not say", () => {
    render(<TablePagination page={2} pageSize={50} total={null} cursor={{ hasNext: true }} onPage={vi.fn()} onPageSize={vi.fn()} />)
    expect(screen.queryByText(/Сторінка|Page \d/)).toBeNull()
    expect(screen.queryByText(/Усього|Total/)).toBeNull()
    expect(screen.getByRole("button", { name: /Далі|Next/ })).toHaveProperty("disabled", false)
    expect(screen.getByRole("button", { name: /Назад|Back|Previous/ })).toHaveProperty("disabled", false)
  })
})
