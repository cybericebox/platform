import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("@/api/exercises/deploy", () => ({ getTestRunLengths: vi.fn() }))

import { getTestRunLengths } from "@/api/exercises/deploy"
import { t } from "@/i18n/t"
import { runMinutes, TestStartDialog } from "./TestStartDialog"

const variants = [
  { index: 0, label: "Варіант 1", disabled: false },
  { index: 1, label: "Варіант 2", disabled: true, reason: "Немає лабораторій" },
]

describe("TestStartDialog", () => {
  beforeEach(() => { vi.mocked(getTestRunLengths).mockReset() })

  it("offers the variant only: the length is not chosen", async () => {
    vi.mocked(getTestRunLengths).mockResolvedValue({ AllowedMinutes: [30, 60, 120], DefaultMinutes: 60 })
    const onStart = vi.fn()
    render(<TestStartDialog variants={variants} busy={false} onStart={onStart} onClose={vi.fn()} />)
    expect(screen.getByRole("button", { name: t("ed.d.start.go") })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole("button", { name: t("ed.d.start.go") })).toBeEnabled())
    expect(screen.getByText("Варіант 1")).toBeTruthy()
    expect(screen.queryByText("1 год")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.start.go") }))
    expect(onStart).toHaveBeenCalledWith(0)
  })

  it("offers the variant open in the editor, unless it cannot start", async () => {
    vi.mocked(getTestRunLengths).mockResolvedValue({ AllowedMinutes: [60], DefaultMinutes: 60 })
    const two = [variants[0], { index: 1, label: "Варіант 2", disabled: false }]
    const view = render(<TestStartDialog variants={two} current={1} busy={false} onStart={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText("Варіант 2")).toBeTruthy()
    view.unmount()
    render(<TestStartDialog variants={variants} current={1} busy={false} onStart={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText("Варіант 1")).toBeTruthy()
  })

  it("the variant that cannot start shows its reason and blocks the start", async () => {
    vi.mocked(getTestRunLengths).mockResolvedValue({ AllowedMinutes: [60], DefaultMinutes: 60 })
    render(<TestStartDialog variants={[variants[1]]} busy={false} onStart={vi.fn()} onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText("Немає лабораторій")).toBeTruthy())
    expect(screen.getByRole("button", { name: t("ed.d.start.go") })).toBeDisabled()
  })

  it("a failed read of the lengths does not block the start", async () => {
    vi.mocked(getTestRunLengths).mockRejectedValue(new Error("down"))
    const onStart = vi.fn()
    render(<TestStartDialog variants={variants} busy={false} onStart={onStart} onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole("button", { name: t("ed.d.start.go") })).toBeEnabled())
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.start.go") }))
    expect(onStart).toHaveBeenCalledWith(0)
  })

  it("names the operation while starting and cannot be closed", async () => {
    vi.mocked(getTestRunLengths).mockResolvedValue({ AllowedMinutes: [60], DefaultMinutes: 60 })
    const onClose = vi.fn()
    render(<TestStartDialog variants={variants} busy onStart={vi.fn()} onClose={onClose} />)
    expect((await screen.findAllByText(t("ed.d.start.busy"))).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: t("ed.d.cancel") })).toBeDisabled()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    expect(onClose).not.toHaveBeenCalled()
  })

  it("the run lasts the limit of the estimate, else the platform's default", () => {
    expect(runMinutes(40, { AllowedMinutes: [], DefaultMinutes: 120, MaxMinutes: 480 })).toBe(60)
    expect(runMinutes(400, { AllowedMinutes: [], DefaultMinutes: 120, MaxMinutes: 480 })).toBe(480)
    expect(runMinutes(0, { AllowedMinutes: [], DefaultMinutes: 120 })).toBe(120)
    expect(runMinutes(0, null)).toBe(60)
  })
})
