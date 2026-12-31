import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { Proposal } from "@/api/exercises/proposals"

const h = vi.hoisted(() => ({ isAdmin: true, canPublish: true, id: "" }))

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/components/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/components/shell/AccessContext", () => ({
  useExerciseAccess: () => ({ access: { IsAdmin: h.isAdmin, CanCreateCatalog: h.isAdmin, CanPublish: h.canPublish, CanDelete: false, CanExport: false, CanImport: false, Events: [] }, loading: false }),
}))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ me: { Email: "viewer@cib.test" } }) }))
vi.mock("@/api/events/list", () => ({ listEventOptions: vi.fn().mockResolvedValue([]), listNearestEvents: vi.fn().mockResolvedValue([]), getEventOption: vi.fn().mockRejectedValue(new Error("missing")) }))
vi.mock("@/api/tablePrefs", () => ({ getTablePrefs: vi.fn().mockResolvedValue(null), putTablePrefs: vi.fn().mockResolvedValue({}), deleteTablePrefs: vi.fn().mockResolvedValue(undefined) }))
const push = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.id ? `id=${h.id}` : ""), usePathname: () => "/proposals", useRouter: () => ({ push, replace: vi.fn() }) }))
vi.mock("@/api/exercises/proposals", async (original) => ({ ...await original<typeof import("@/api/exercises/proposals")>(), listProposals: vi.fn(), decideProposal: vi.fn(), getProposalChanges: vi.fn(), getSharing: vi.fn(), takeBackFromAllEvents: vi.fn() }))
vi.mock("@/api/exercises/versions", () => ({ getVersion: vi.fn().mockResolvedValue({ Variants: [{ ID: "var1" }] }) }))

import { decideProposal, getProposalChanges, getSharing, listProposals, takeBackFromAllEvents } from "@/api/exercises/proposals"
import { toast } from "@/components/ui/toast"
import ProposalsPage from "./page"

const proposal: Proposal = {
  ID: "p1", ExerciseID: "e1", ExerciseName: "Header tricks", Status: "pending", VersionID: "v2", Version: 5,
  Note: "Worked well", ProposedByName: "Olena K.", ProposedAt: "2026-09-20T10:00:00Z", DecidedAt: null, DecidedByName: "", DecisionNote: "",
}

// The page reads the three statuses and filters here, so each read answers with its own rows only.
const serve = (...items: Proposal[]) => vi.mocked(listProposals).mockImplementation(async (status) => items.filter((item) => item.Status === status))

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, "", "/proposals")
  window.localStorage.clear()
  h.isAdmin = true
  h.id = ""
  h.canPublish = true
  serve(proposal)
  vi.mocked(getProposalChanges).mockResolvedValue({ Base: { VersionID: "v1", Version: 3 }, Proposed: { VersionID: "v2", Version: 5 }, Card: ["story"], Tasks: [{ Name: "Trace", Change: "added", Fields: [] }], Stand: { Changed: true, Devices: [] } })
  vi.mocked(getSharing).mockResolvedValue({ AllEvents: null, Open: null, History: [], CanPropose: false, CanWithdraw: false, CanTakeBack: false })
})

describe("proposals page", () => {
  it("opens on the pending proposals and shows another status when the filter is changed", async () => {
    serve(proposal, { ...proposal, ID: "p2", ExerciseName: "Old trick", Status: "approved" })
    render(<ProposalsPage />)
    expect(await screen.findByText("Header tricks")).toBeInTheDocument()
    expect(screen.queryByText("Old trick")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "ui.table.filterEdit" }))
    fireEvent.click(await screen.findByRole("checkbox", { name: /exercises\.proposals\.status\.approved/ }))
    expect(await screen.findByText("Old trick")).toBeInTheDocument()
    expect(screen.getByText("Header tricks")).toBeInTheDocument()
  })

  it("shows an empty section, not a search that found nothing, while only its own default filter is on", async () => {
    serve()
    render(<ProposalsPage />)
    expect(await screen.findByText("exercises.proposals.empty.pending")).toBeInTheDocument()
    expect(screen.queryByText("ui.table.nothingFound")).not.toBeInTheDocument()
  })

  it("leaves a way to see all when nothing waits", async () => {
    serve({ ...proposal, Status: "approved" })
    render(<ProposalsPage />)
    expect(await screen.findByText("exercises.proposals.empty.pending")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.proposals.showAll" }))
    expect(await screen.findByText("Header tricks")).toBeInTheDocument()
  })

  it("says nothing was ever proposed when all are shown and there are none", async () => {
    serve()
    render(<ProposalsPage />)
    fireEvent.click(await screen.findByRole("button", { name: "exercises.proposals.showAll" }))
    expect(await screen.findByText("exercises.proposals.empty.all")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "exercises.proposals.showAll" })).toBeNull()
  })

  const open = async () => {
    h.id = "p1"
    render(<ProposalsPage />)
    return screen.findByRole("heading", { level: 1, name: "Header tricks" })
  }

  it("opens the page of a proposal from its row", async () => {
    render(<ProposalsPage />)
    expect(await screen.findByRole("link", { name: "Header tricks" })).toHaveAttribute("href", "/proposals?id=p1")
    fireEvent.click(screen.getByText("exercises.sharing.allEvents"))
    expect(push).toHaveBeenCalledWith("/proposals?id=p1")
  })

  it("shows what changed, the version and the test stand, with no way to edit", async () => {
    await open()
    expect(await screen.findByText("exercises.proposals.changesSince")).toBeInTheDocument()
    expect(screen.getByText("exercises.proposals.change.added")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "exercises.proposals.openVersion" })).toHaveAttribute("href", "/detail?id=e1&version=v2")
    expect(await screen.findByRole("link", { name: "exercises.proposals.testStand" })).toHaveAttribute("href", "/test?exercise=e1&version=v2&variant=var1")
  })

  it("returns only with remarks written, then the list is read again", async () => {
    vi.mocked(decideProposal).mockImplementation(async () => { serve({ ...proposal, Status: "returned" }); return proposal })
    await open()
    fireEvent.click(screen.getByRole("button", { name: "exercises.proposals.return" }))
    const confirm = await screen.findByRole("dialog", { name: "exercises.proposals.ask.return" })
    fireEvent.click(within(confirm).getByRole("button", { name: "exercises.proposals.return" }))
    expect(within(confirm).getByRole("alert")).toHaveTextContent("exercises.proposals.noteRequired")
    expect(decideProposal).not.toHaveBeenCalled()
    fireEvent.change(within(confirm).getByLabelText(/exercises\.proposals\.note\.return/), { target: { value: "Fix task 2" } })
    fireEvent.click(within(confirm).getByRole("button", { name: "exercises.proposals.return" }))
    await waitFor(() => expect(decideProposal).toHaveBeenCalledWith("p1", "return", "Fix task 2"))
    expect(toast.success).toHaveBeenCalledWith("exercises.proposals.done.return")
    await waitFor(() => expect(push).toHaveBeenCalledWith("/proposals"))
  })

  it("keeps no changes card on a decided first version", async () => {
    serve({ ...proposal, Status: "rejected" })
    vi.mocked(getProposalChanges).mockResolvedValue({ Base: null, Proposed: { VersionID: "v2", Version: 5 }, Card: [], Tasks: [], Stand: { Changed: false, Devices: [] } })
    await open()
    await waitFor(() => expect(getProposalChanges).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText("exercises.proposals.changes")).toBeNull())
    expect(screen.queryByText("exercises.proposals.firstCheck")).toBeNull()
  })

  it("closes the open module for all events, with a reason written", async () => {
    serve({ ...proposal, Status: "approved" })
    vi.mocked(getSharing).mockResolvedValue({ AllEvents: { VersionID: "v2", Version: 5, AcceptedAt: "2026-09-21T10:00:00Z", LatestVersion: 5, Behind: false }, Open: null, History: [], CanPropose: false, CanWithdraw: false, CanTakeBack: true })
    vi.mocked(takeBackFromAllEvents).mockResolvedValue()
    await open()
    fireEvent.click(await screen.findByRole("button", { name: "exercises.sharing.takeBack" }))
    const confirm = await screen.findByRole("dialog", { name: "exercises.sharing.takeBackTitle" })
    fireEvent.click(within(confirm).getByRole("button", { name: "exercises.sharing.takeBack" }))
    expect(within(confirm).getByRole("alert")).toHaveTextContent("exercises.proposals.closeReasonRequired")
    expect(takeBackFromAllEvents).not.toHaveBeenCalled()
    fireEvent.change(within(confirm).getByLabelText(/exercises\.proposals\.note\.reject/), { target: { value: "Flag leaked" } })
    fireEvent.click(within(confirm).getByRole("button", { name: "exercises.sharing.takeBack" }))
    await waitFor(() => expect(takeBackFromAllEvents).toHaveBeenCalledWith("e1", "Flag leaked"))
    await waitFor(() => expect(screen.queryByRole("button", { name: "exercises.sharing.takeBack" })).toBeNull())
  })

  it("draws no accept button on one's own offer and says why", async () => {
    serve({ ...proposal, CanAccept: false })
    await open()
    expect(screen.getByRole("button", { name: "exercises.proposals.return" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "exercises.proposals.approve" })).toBeNull()
    expect(screen.getByText("exercises.proposals.ownOffer")).toBeInTheDocument()
  })

  it("gives a reader without the right no decisions", async () => {
    h.canPublish = false
    await open()
    expect(screen.queryByRole("button", { name: "exercises.proposals.approve" })).toBeNull()
    expect(screen.queryByRole("button", { name: "exercises.proposals.reject" })).toBeNull()
  })

  it("is closed to non-admins with the centered no-access screen", () => {
    h.isAdmin = false
    render(<ProposalsPage />)
    expect(screen.getByRole("heading", { name: "exercises.proposals.forbidden" })).toBeInTheDocument()
    // Inside the shell: no card, no account, no button of its own.
    expect(screen.queryByRole("button", { name: "auth.noAccess.switch" })).not.toBeInTheDocument()
    expect(listProposals).not.toHaveBeenCalled()
  })

})
