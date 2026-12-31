import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ListArea } from "./ListArea"

const box = (container: HTMLElement) => container.querySelector("[data-list-area]")!

describe("the place of a filter's list", () => {
  it("keeps one height for a long list, loading, nothing found and a failed load", () => {
    const retry = vi.fn()
    const view = render(<ListArea tall empty={false} emptyText="Тегів не знайдено"><ul aria-label="list" /></ListArea>)
    expect(box(view.container)).toHaveClass("h-64")
    view.rerender(<ListArea tall empty emptyText="Тегів не знайдено"><ul aria-label="list" /></ListArea>)
    expect(box(view.container)).toHaveClass("h-64")
    expect(view.container.querySelector("[data-empty-state]")).toHaveTextContent("Тегів не знайдено")
    expect(screen.queryByRole("list")).toBeNull()
    // Tags have a sign of their own, in the same place.
    view.rerender(<ListArea tall empty kind="tag" emptyText="Тегів не знайдено"><ul /></ListArea>)
    expect(box(view.container)).toHaveClass("h-64")
    expect(view.container.querySelector("[data-empty-sign='tag'] svg")).toHaveClass("lucide-tag-search")
    view.rerender(<ListArea tall={false} loading empty emptyText="x"><ul /></ListArea>)
    expect(box(view.container)).toHaveClass("h-64")
    expect(screen.getByRole("status")).toBeInTheDocument()
    view.rerender(<ListArea tall={false} failed={{ cause: new Error("no"), retry }} empty emptyText="x"><ul /></ListArea>)
    expect(box(view.container)).toHaveClass("h-64")
    fireEvent.click(screen.getByRole("button"))
    expect(retry).toHaveBeenCalled()
  })
})
