import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/api/exercises/deploy", () => ({ getTestRunLengths: vi.fn(() => Promise.resolve({ AllowedMinutes: [30, 60], DefaultMinutes: 60 })) }))
vi.mock("@/api/exercises/capabilities", () => ({ getExerciseCapabilities: vi.fn(() => Promise.resolve({ Resources: {} })) }))
vi.mock("@/api/exercises/testLabs", () => ({ getRoom: vi.fn(), createBooking: vi.fn() }))

import { createBooking, getRoom } from "@/api/exercises/testLabs"
import { TestStartDialog } from "./TestStartDialog"

const size = { CPUMillicores: 250, MemoryBytes: 1 }
const sizeOf = () => () => ({ size, largestDevice: size })
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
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
    vi.mocked(getRoom).mockResolvedValue({ Available: false, Via: "", NearestFrom: from })
    vi.mocked(createBooking).mockResolvedValue({ ID: "b", From: from, To: inHours(2), Size: size })
    const onBooked = vi.fn()
    open({ onBooked })
    fireEvent.click(await screen.findByRole("button", { name: "exercises.start.reserve" }))
    expect(await screen.findByText("exercises.start.reserved")).toBeInTheDocument()
    expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({ Start: from, Size: size }))
    expect(onBooked).toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "ed.d.start.go" })).toBeNull()
  })

  it("offers nothing further than the horizon", async () => {
    vi.mocked(getRoom).mockResolvedValue({ Available: false, Via: "", NearestFrom: inHours(72) })
    open()
    expect(await screen.findByText(/exercises\.start\.noneSoon/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "exercises.start.reserve" })).toBeNull()
  })
})
