import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SolveView } from "@/api/exercises/solveCheck"
import { buildSolveCheck } from "@/dev/fixtures/solveCheck"
import { SolveCheckCard } from "./SolveCheckCard"
import { SolveStartDialog } from "./SolveStart"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/components/ui/toast", () => ({ toast }))

const read = (view: SolveView | null, more: object = {}) => ({ view, failed: null, retry: vi.fn(), start: vi.fn(), stop: vi.fn().mockResolvedValue(undefined), ...more })
beforeEach(() => vi.clearAllMocks())

describe("SolveCheckCard", () => {
  it("is not there for a module that was never checked", () => {
    const { container } = render(<SolveCheckCard read={read(buildSolveCheck("none"))} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("says how far a check is and stops it with an answer", async () => {
    const { rerender } = render(<SolveCheckCard read={read(buildSolveCheck("starting"))} />)
    expect(screen.getByText("Запускаємо стенд…")).toBeInTheDocument()
    expect(screen.queryByRole("listitem")).toBeNull()
    const running = read(buildSolveCheck("running"))
    rerender(<SolveCheckCard read={running} />)
    expect(screen.getByText("Розвʼязуємо 2 з 3…")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Зупинити" }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Перевірку зупинено"))
    expect(running.stop).toHaveBeenCalledOnce()
  })

  it("tells the result, what it took and why a task was not checked", () => {
    render(<SolveCheckCard read={read(buildSolveCheck("partial"))} />)
    expect(screen.getByText("Розвʼязано 1 з 4")).toBeInTheDocument()
    expect(screen.getByText("Модуль змінено після перевірки")).toBeInTheDocument()
    expect(screen.getByText(/^Усього: токенів: 450.200 · вартість: 2,41$/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Зупинити" })).toBeNull()
    const web = screen.getByText("Перегляньте камеру спостереження").closest("li")!
    expect(within(web).getByText("не перевірено")).toHaveAttribute("tabindex", "0")
    const first = screen.getByText("Знайдіть відкриті порти").closest("li")!
    expect(within(first).queryByText(/robots/)).toBeNull()
    fireEvent.click(within(first).getByRole("button", { name: "Кроки: 3" }))
    expect(within(first).getByText(/robots/)).toBeInTheDocument()
  })

  it("leaves out a cost the server does not name", () => {
    const view = buildSolveCheck("done")
    view.Check!.Cost = 0
    view.Check!.Tasks.forEach((task) => { task.Cost = 0 })
    render(<SolveCheckCard read={read(view)} />)
    expect(screen.queryByText(/вартість/)).toBeNull()
  })

  it("says why a check failed, and offers to read again what was not read", () => {
    const { rerender } = render(<SolveCheckCard read={read(buildSolveCheck("failed"))} />)
    expect(screen.getByText("Не вдалося перевірити: стенд не запустився або його видалено")).toBeInTheDocument()
    const failed = read(null, { failed: new Error("down") })
    rerender(<SolveCheckCard read={failed} />)
    fireEvent.click(screen.getByRole("button", { name: "Спробувати ще раз" }))
    expect(failed.retry).toHaveBeenCalledOnce()
  })
})

describe("SolveStartDialog", () => {
  it("names the tokens, starts on the person's word and answers", async () => {
    const start = vi.fn().mockResolvedValue(true), onClose = vi.fn()
    render(<SolveStartDialog open start={start} onClose={onClose} />)
    expect(screen.getByText(/Перевірка витрачає токени моделі\./)).toBeInTheDocument()
    expect(start).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Перевірити розвʼязанням" }))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(toast.success).toHaveBeenCalledWith("Перевірку запущено")
  })

  it("keeps the question open with the reason of a refusal", async () => {
    const onClose = vi.fn()
    render(<SolveStartDialog open start={vi.fn().mockRejectedValue(new Error("no"))} onClose={onClose} />)
    fireEvent.click(screen.getByRole("button", { name: "Перевірити розвʼязанням" }))
    expect(await screen.findByRole("alert")).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
