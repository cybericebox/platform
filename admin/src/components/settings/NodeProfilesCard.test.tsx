import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

const api = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), write: true, toast: vi.fn() }))
vi.mock("@/api/platformLimits", () => ({ getNodeProfiles: api.get, saveNodeProfiles: api.save }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => api.write }) }))
vi.mock("@/components/ui/toast", () => ({ toast: { error: api.toast, success: vi.fn() } }))

import { clearPageCache } from "@/lib/pageCache"
import { NodeProfilesCard } from "./NodeProfilesCard"

const view = (Container: number, MicroVM: number, VM: number) => ({
  Custom: true,
  UpdatedAt: null,
  Fields: Object.entries({ Container, MicroVM, VM }).map(([Key, Value]) => ({ Key, Value })),
  RunnableNow: { Container: true, MicroVM: false, VM: false },
})
const toggle = (name: string) => screen.getByRole("switch", { name })

describe("NodeProfilesCard", () => {
  beforeEach(() => {
    clearPageCache()
    api.write = true
    api.toast.mockReset()
    api.get.mockReset().mockResolvedValue(view(1, 0, 0))
    api.save.mockReset()
  })

  it("saves the changed set only with Save, and shows the missing server at the row", async () => {
    let answer: (value: unknown) => void = () => {}
    api.save.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    render(<NodeProfilesCard />)
    await screen.findByRole("switch", { name: "Контейнер" })
    expect(screen.queryByText("Немає сервера")).toBeNull()
    expect(screen.getByRole("button", { name: "Зберегти" })).toBeDisabled()

    fireEvent.click(toggle("МікроВМ"))
    expect(screen.getAllByText("Немає сервера")).toHaveLength(1)
    expect(api.save).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    await waitFor(() => expect(api.save).toHaveBeenCalledWith({ Container: 1, MicroVM: 1, VM: 0 }))
    // Switched while saving: stays unsaved.
    fireEvent.click(toggle("Віртуальна машина"))
    answer(view(1, 1, 0))
    await waitFor(() => expect(screen.getByRole("button", { name: "Зберегти" })).toBeEnabled())
    expect(toggle("Віртуальна машина").getAttribute("aria-checked")).toBe("true")
  })

  it("returns to the saved set on Cancel", async () => {
    render(<NodeProfilesCard />)
    fireEvent.click(await screen.findByRole("switch", { name: "МікроВМ" }))
    fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
    expect(toggle("МікроВМ").getAttribute("aria-checked")).toBe("false")
    expect(api.save).not.toHaveBeenCalled()
  })

  it("keeps the last profile on and says why beside it", async () => {
    render(<NodeProfilesCard />)
    fireEvent.click(await screen.findByRole("switch", { name: "Контейнер" }))
    expect(screen.getByRole("alert").textContent).toBe("Потрібен хоча б один профіль.")
    expect(toggle("Контейнер").getAttribute("aria-checked")).toBe("true")
    expect(api.save).not.toHaveBeenCalled()
  })

  it("keeps the change and says why when the save is refused", async () => {
    api.save.mockRejectedValue(new Error("no"))
    render(<NodeProfilesCard />)
    fireEvent.click(await screen.findByRole("switch", { name: "МікроВМ" }))
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    await waitFor(() => expect(api.toast).toHaveBeenCalled())
    expect(toggle("МікроВМ").getAttribute("aria-checked")).toBe("true")
    await waitFor(() => expect(screen.getByRole("button", { name: "Зберегти" })).toBeEnabled())
  })

  it("is read-only without the right to change settings", async () => {
    api.write = false
    render(<NodeProfilesCard />)
    expect((await screen.findByRole("switch", { name: "Контейнер" })).hasAttribute("disabled")).toBe(true)
  })
})
