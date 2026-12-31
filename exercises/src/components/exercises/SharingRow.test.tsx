import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }))
vi.mock("@/components/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/api/exercises/proposals", () => ({ getSharing: vi.fn(), proposeExercise: vi.fn(), withdrawProposal: vi.fn(), takeBackFromAllEvents: vi.fn() }))

import { ApiError } from "@/api/client"
import { getSharing, proposeExercise, takeBackFromAllEvents, withdrawProposal, type Proposal, type Sharing } from "@/api/exercises/proposals"
import { SharingRow } from "./SharingRow"

const sharing = (over: Partial<Sharing> = {}): Sharing => ({ AllEvents: null, Open: null, History: [], CanPropose: true, CanWithdraw: false, CanTakeBack: false, ...over })
const round = (over: Partial<Proposal> = {}): Proposal => ({ ID: "p1", ExerciseID: "m1", ExerciseName: "M", Status: "pending", VersionID: "v", Version: 3, Note: "", ProposedByName: "", ProposedAt: "", DecidedAt: null, DecidedByName: "Maria", DecisionNote: "", ...over })
const onClosed = vi.fn()
const show = (value: Sharing) => { vi.mocked(getSharing).mockResolvedValue(value); render(<SharingRow moduleId="m1" version={0} onClosed={onClosed} />) }

beforeEach(() => vi.clearAllMocks())

describe("«All events» on the access card", () => {
  it("sends a module that is not opened to be checked", async () => {
    vi.mocked(proposeExercise).mockResolvedValue(round())
    show(sharing())
    expect(await screen.findByText("exercises.sharing.closed")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.sharing.publish" }))
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "exercises.propose.submit" }))
    await waitFor(() => expect(proposeExercise).toHaveBeenCalledWith("m1", ""))
    await waitFor(() => expect(getSharing).toHaveBeenCalledTimes(2))
  })

  it("withdraws a waiting check", async () => {
    vi.mocked(withdrawProposal).mockResolvedValue(undefined)
    show(sharing({ Open: round(), CanPropose: false, CanWithdraw: true }))
    expect(await screen.findByText('exercises.sharing.waiting {"version":3}')).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.sharing.withdraw" }))
    expect(withdrawProposal).not.toHaveBeenCalled()
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "exercises.sharing.withdraw" }))
    await waitFor(() => expect(withdrawProposal).toHaveBeenCalledWith("p1"))
  })

  it("shows the remarks of a returned one and offers to send again", async () => {
    show(sharing({ History: [round({ Status: "returned", DecisionNote: "Fix task 2" })] }))
    expect(await screen.findByText("Fix task 2")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "exercises.sharing.again" })).toBeInTheDocument()
  })

  it("says which version events see and takes it back after a question", async () => {
    vi.mocked(takeBackFromAllEvents).mockResolvedValue(undefined)
    show(sharing({ AllEvents: { VersionID: "v", Version: 3, AcceptedAt: "", LatestVersion: 5, Behind: true }, CanTakeBack: true }))
    expect(await screen.findByText('exercises.sharing.behind {"seen":3,"latest":5}')).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "exercises.sharing.newer" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.sharing.takeBack" }))
    expect(takeBackFromAllEvents).not.toHaveBeenCalled()
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "exercises.sharing.takeBack" }))
    await waitFor(() => expect(takeBackFromAllEvents).toHaveBeenCalledWith("m1"))
    // the page reads the module again: its mark «all events» goes
    await waitFor(() => expect(onClosed).toHaveBeenCalled())
  })

  it("is not there for who may not read it", async () => {
    vi.mocked(getSharing).mockRejectedValue(new ApiError(403, "no"))
    const { container } = render(<SharingRow moduleId="m1" version={0} />)
    await waitFor(() => expect(getSharing).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
