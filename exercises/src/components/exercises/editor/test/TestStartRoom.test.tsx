import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string) => (key === "exercises.book.locale" ? "uk-UA" : key) }))
vi.mock("@/api/exercises/deploy", () => ({ getTestRunLengths: vi.fn(() => Promise.resolve({ AllowedMinutes: [30, 60], DefaultMinutes: 60 })) }))
vi.mock("@/api/exercises/capabilities", () => ({ getExerciseCapabilities: vi.fn(() => Promise.resolve({ Resources: {} })) }))
vi.mock("@/api/exercises/testLabs", () => ({ getRoom: vi.fn(), createBooking: vi.fn() }))

import { createBooking, getRoom } from "@/api/exercises/testLabs"
import { TestStartDialog } from "./TestStartDialog"

const size = { CPUMillicores: 250, MemoryBytes: 1 }
const sizeOf = () => () => ({ size, largestDevice: size })
/** A half hour of the browser's clock about that far ahead, as the server lists free starts. */
const inHours = (hours: number) => new Date(Math.ceil((Date.now() + hours * 3_600_000) / 1_800_000) * 1_800_000).toISOString()
const busy = (...starts: string[]) => ({ Available: false, Via: "" as const, NearestFrom: starts[0] ?? null, Starts: starts })
const open = (props = {}) => render(<TestStartDialog variants={[{ index: 0, label: "1", disabled: false } as never]} busy={false} onStart={vi.fn()} onClose={vi.fn()} sizeOf={sizeOf} {...props} />)

describe("TestStartDialog: the room", () => {
  beforeEach(() => vi.mocked(createBooking).mockReset())

  it("starts when there is room", async () => {
    vi.mocked(getRoom).mockResolvedValue({ Available: true, Via: "pool", NearestFrom: null })
    open()
    await waitFor(() => expect(screen.getByRole("button", { name: "ed.d.start.go" })).toBeEnabled())
  })

  it("offers to reserve the nearest window instead of starting", async () => {
    const from = inHours(1)
    vi.mocked(getRoom).mockResolvedValue(busy(from))
    vi.mocked(createBooking).mockResolvedValue({ ID: "b", From: from, To: inHours(2), Size: size })
    const onBooked = vi.fn()
    open({ onBooked })
    fireEvent.click(await screen.findByRole("button", { name: "exercises.start.reserve" }))
    expect(await screen.findByText("exercises.start.reserved")).toBeInTheDocument()
    expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({ Start: from, Size: size }))
    expect(onBooked).toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "ed.d.start.go" })).toBeNull()
  })

  it("a lab that never fits says so and offers neither a start nor a booking", async () => {
    vi.mocked(getRoom).mockResolvedValue({ Available: false, Via: "", NearestFrom: null, Never: "device" })
    open()
    expect(await screen.findByText("exercises.start.never.device")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "ed.d.start.go" })).toBeNull()
    expect(screen.queryByRole("button", { name: "exercises.start.reserve" })).toBeNull()
    expect(screen.getByRole("heading", { name: "exercises.start.neverTitle" })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("button", { name: "exercises.start.close" })).toHaveFocus())
  })

  it("with one variant says what happened in the title, offers no choice and focuses the main action", async () => {
    vi.mocked(getRoom).mockResolvedValue(busy(inHours(1)))
    open()
    const reserve = await screen.findByRole("button", { name: "exercises.start.reserve" })
    expect(screen.getByRole("heading", { name: "exercises.start.busyTitle" })).toBeInTheDocument()
    expect(screen.queryByText("ed.d.start.variant")).toBeNull()
    await waitFor(() => expect(reserve).toHaveFocus())
  })

  it("says that a time can be reserved without naming the moment, and lists the half hours of another day", async () => {
    vi.mocked(getRoom).mockResolvedValue(busy(inHours(1), inHours(2)))
    open()
    expect(await screen.findByText("exercises.start.canReserve")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.start.otherTime" }))
    expect(screen.getByRole("button", { name: "exercises.start.day" })).toBeInTheDocument()
    expect(screen.getByLabelText("exercises.start.time")).toBeInTheDocument()
  })

  it("with no free half hour says there is none and offers nothing to reserve", async () => {
    vi.mocked(getRoom).mockResolvedValue(busy())
    open()
    expect(await screen.findByText(/exercises\.start\.noneSoon/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "exercises.start.reserve" })).toBeNull()
  })
})
