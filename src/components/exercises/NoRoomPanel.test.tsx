import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { NormalizedVariant } from "@/api/exercises/versions"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, string | number>) => key === "exercises.book.locale" ? "uk-UA" : vars ? `${key} ${Object.values(vars).join(" ")}` : key }))
vi.mock("@/api/exercises/capabilities", () => ({ getExerciseCapabilities: vi.fn() }))
vi.mock("@/api/exercises/testLabs", () => ({ getRoom: vi.fn(), listBookings: vi.fn(), createBooking: vi.fn(), cancelBooking: vi.fn() }))

import { ApiError } from "@/api/client"
import { getExerciseCapabilities } from "@/api/exercises/capabilities"
import { createBooking, getRoom, listBookings } from "@/api/exercises/testLabs"
import { NoRoomPanel } from "./NoRoomPanel"
import { RESOURCES_CONFIG } from "@/test/resourcesConfig"

const MIB = 1024 ** 2
const variant = { ID: "v1", Index: 0, Note: "", Tasks: [], Topology: { Devices: [{ ID: "d1", Name: "web", ResourcePreset: "micro" }] } } as unknown as NormalizedVariant
const noRoom = (context?: Record<string, string>) => new ApiError(409, { Status: { Code: 72509, Message: "x", ...(context ? { Context: context } : {}) } }, "x", undefined, 72509)
const resources = { Min: { CPUMillicores: 100, MemoryBytes: 128 * MIB, Devices: 1, Blocks: 2 }, Max: { CPUMillicores: 100, MemoryBytes: 128 * MIB, Devices: 1, Blocks: 2 }, Variants: [{ VariantID: "v1", CPUMillicores: 100, MemoryBytes: 128 * MIB, Devices: 1, Blocks: 2 }], SpreadPercent: 0, VariantsDiffer: false, Outside: [], ResourceHeavy: false }
const size = { CPUMillicores: 100, MemoryBytes: 128 * MIB }
const inHours = (hours: number) => new Date(Math.ceil((Date.now() + hours * 3_600_000) / 60_000) * 60_000).toISOString()
const reserveButton = () => screen.findByRole("button", { name: /exercises\.start\.reserve / })

describe("NoRoomPanel (72509)", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getExerciseCapabilities).mockResolvedValue({ Laboratories: true, MaxLabGateways: 10, Resources: RESOURCES_CONFIG })
    vi.mocked(listBookings).mockResolvedValue([])
  })

  it("reserves the window from the error for the length of the test, with the variant's size", async () => {
    const start = inHours(3)
    vi.mocked(createBooking).mockResolvedValue({ ID: "b1", From: start, To: inHours(4), Size: size })
    render(<NoRoomPanel error={noRoom({ nearest_from: start })} variant={variant} resources={resources} minutes={45} onRetry={vi.fn()} />)
    await waitFor(async () => expect(await reserveButton()).toBeEnabled())
    fireEvent.click(await reserveButton())
    await waitFor(() => expect(createBooking).toHaveBeenCalledWith({ Start: start, DurationMinutes: 45, Size: size, LargestDevice: { CPUMillicores: 15, MemoryBytes: 64 * MIB } }))
    expect(await screen.findByText(/exercises\.start\.reserved/)).toBeInTheDocument()
    expect(getRoom).not.toHaveBeenCalled()
  })

  it("asks the room endpoint when the error carries no window", async () => {
    vi.mocked(getRoom).mockResolvedValue({ Available: false, Via: "", NearestFrom: inHours(2) })
    render(<NoRoomPanel error={noRoom()} variant={variant} resources={null} onRetry={vi.fn()} />)
    expect(await reserveButton()).toBeInTheDocument()
    expect(getRoom).toHaveBeenCalledWith({ CPUMillicores: 15, MemoryBytes: 64 * MIB }, { CPUMillicores: 15, MemoryBytes: 64 * MIB }, undefined)
  })

  it("offers nothing further than a reservation may start", async () => {
    render(<NoRoomPanel error={noRoom({ nearest_from: inHours(72) })} variant={variant} resources={resources} onRetry={vi.fn()} />)
    expect(screen.getByText(/exercises\.start\.noneSoon/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /exercises\.start\.reserve / })).toBeNull()
    expect(screen.getByRole("button", { name: "error.load.retry" })).toBeInTheDocument()
  })

  it("moves to the next window when the reserved one is taken", async () => {
    vi.mocked(createBooking).mockRejectedValue(noRoom({ nearest_from: inHours(5) }))
    render(<NoRoomPanel error={noRoom({ nearest_from: inHours(3) })} variant={variant} resources={resources} onRetry={vi.fn()} />)
    await waitFor(async () => expect(await reserveButton()).toBeEnabled())
    fireEvent.click(await reserveButton())
    expect(await screen.findByText("exercises.start.taken")).toBeInTheDocument()
    expect(await reserveButton()).toBeEnabled()
  })

  it("does not offer a fourth window", async () => {
    vi.mocked(listBookings).mockResolvedValue(["a", "b", "c"].map((ID) => ({ ID, From: inHours(1), To: inHours(2), Size: size })))
    render(<NoRoomPanel error={noRoom({ nearest_from: inHours(3) })} variant={variant} resources={resources} onRetry={vi.fn()} />)
    expect(await screen.findByText(/exercises\.book\.limit\.tooMany/)).toBeInTheDocument()
    expect(await reserveButton()).toBeDisabled()
  })
})
