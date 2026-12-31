import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SettingsTab } from "./SettingsTab"

const mocks = vi.hoisted(() => ({ settings: vi.fn(), put: vi.fn() }))
vi.mock("@/api/resourceCalendar", () => ({ getSettings: mocks.settings, putSettings: mocks.put }))
const settings = { TestPool: { CPUMillicores: 4000, MemoryBytes: 16 * 1024 ** 3 } }
const show = () => render(<SettingsTab canWrite onSaved={() => {}} stats={null} statsError={null} onRetryStats={() => {}} />)
beforeEach(() => {
  vi.clearAllMocks()
  mocks.settings.mockResolvedValue(settings)
})

describe("test pool settings", () => {
  const save = () => screen.getByRole("button", { name: "Зберегти" })
  // The buttons keep their place and are not seen until something changes.
  const hidden = () => save().closest(".invisible") !== null

  it("shows vCPU and GiB, and Save with Cancel only when something changed", async () => {
    show()
    const input = await screen.findByDisplayValue("4")
    expect(screen.getByDisplayValue("16")).toBeInTheDocument()
    expect(hidden()).toBe(true)
    fireEvent.change(input, { target: { value: "04" } })
    expect(hidden()).toBe(true)
    fireEvent.submit(input.closest("form")!)
    expect(mocks.put).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: "2.5" } })
    expect(hidden()).toBe(false)
    expect(save()).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
    expect(input).toHaveValue(4)
    expect(hidden()).toBe(true)
  })

  it("sends thousandths and bytes, and keeps a newer amount while a save is pending", async () => {
    let resolve!: (value: unknown) => void
    mocks.put.mockReturnValue(new Promise((done) => { resolve = done }))
    show()
    const input = await screen.findByDisplayValue("4")
    fireEvent.change(input, { target: { value: "2.5" } })
    fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
    expect(mocks.put).toHaveBeenCalledWith({ TestPool: { CPUMillicores: 2500, MemoryBytes: 16 * 1024 ** 3 } })
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: "3" } })
    resolve({ Settings: { TestPool: { ...settings.TestPool, CPUMillicores: 2500 } }, Conflicts: [] })
    await waitFor(() => expect(save()).toBeEnabled())
    expect(input).toHaveValue(3)
  })
})
