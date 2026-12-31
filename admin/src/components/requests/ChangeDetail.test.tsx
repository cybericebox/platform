import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ApiError } from "@/api/client"
import type { ResourceRequestCard } from "@/api/resourceRequests"
import { ChangeDetail } from "./ChangeDetail"

const apiGet = vi.fn()
const apiPost = vi.fn()
let permissions = ["infrastructure.write"]
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), apiGet: (...a: unknown[]) => apiGet(...a), apiPost: (...a: unknown[]) => apiPost(...a) }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (perm: string) => permissions.includes(perm) }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

const G = 1024 ** 3
const card = (over: Partial<ResourceRequestCard> = {}): ResourceRequestCard => ({
  ID: "c1", Kind: "reservation_change", Status: "pending", SubjectType: "event", SubjectID: "e1", SubjectName: "Autumn CTF", RequestedByName: "Ігор",
  RequestedAt: "2026-10-03T10:00:00Z", AskedCPUMillicores: 36000, AskedMemoryBytes: 128 * G, From: null, To: null, DatesAsked: false, Fits: false,
  Reason: "More teams", DecisionNote: "", DecidedByName: "", DecidedAt: null,
  Change: { Size: { CPUMillicores: 36000, MemoryBytes: 128 * G }, Dynamic: null, WindowStart: null, WindowEnd: null, CurrentSize: { CPUMillicores: 24000, MemoryBytes: 96 * G }, CurrentFrom: "2026-10-10T10:00:00Z", CurrentTo: "2026-10-11T10:00:00Z" },
  Resources: { Fits: false, UnplacedTeams: 6, MissingCPUMillicores: 4000, MissingMemoryBytes: 32 * G, From: "2026-10-10T10:00:00Z", To: "2026-10-10T20:00:00Z", Overlaps: [{ EventID: "e2", EventName: "Winter camp", From: "2026-10-10T10:00:00Z", To: "2026-10-12T10:00:00Z", CPUMillicores: 16000, MemoryBytes: 64 * G }] },
  ...over,
})

describe("a change of a reservation", () => {
  beforeEach(() => { apiGet.mockReset(); apiPost.mockReset(); permissions = ["infrastructure.write"] })

  it("says what would change and what is missing", async () => {
    apiGet.mockResolvedValue(card())
    render(<ChangeDetail id="c1" />)
    const table = await screen.findByRole("table", { name: "Що зміниться" })
    expect(apiGet).toHaveBeenCalledWith("/api/resource-requests/reservation_change/c1")
    expect(within(table).getByText("24 vCPU")).toBeInTheDocument()
    expect(within(table).getByText("36 vCPU")).toBeInTheDocument()
    expect(within(table).getByText("без змін")).toBeInTheDocument()
    expect(screen.getByText("Не поміщається")).toBeInTheDocument()
    expect(screen.getByText("4 vCPU")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Winter camp" })).toHaveAttribute("href", "/events/detail?id=e2")
  })

  it("approves with a note, and asks again when it does not fit", async () => {
    apiGet.mockResolvedValue(card())
    apiPost.mockRejectedValueOnce(new ApiError(409, { Status: { Code: 72504 } }, "", undefined, 72504)).mockResolvedValue({})
    render(<ChangeDetail id="c1" />)
    fireEvent.click(await screen.findByRole("button", { name: "Погодити" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: " ok " } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Погодити" }))
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith("/api/infrastructure/calendar/change-requests/c1/decision", { Approve: true, Note: "ok" }))
    fireEvent.click(await screen.findByRole("button", { name: "Зберегти все одно" }))
    await waitFor(() => expect(apiPost).toHaveBeenLastCalledWith("/api/infrastructure/calendar/change-requests/c1/decision", { Approve: true, Note: "ok", AllowConflicts: true }))
  })

  it("shows a decided request with no decision and no room", async () => {
    apiGet.mockResolvedValue(card({ Status: "rejected", DecidedByName: "Адмін", DecidedAt: "2026-10-04T10:00:00Z", DecisionNote: "Too much", Resources: null }))
    render(<ChangeDetail id="c1" />)
    expect(await screen.findByText("Too much")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Погодити" })).toBeNull()
    expect(screen.queryByText("Чи вистачає ресурсів")).toBeNull()
  })

  it("is read only without the right to decide", async () => {
    permissions = []
    apiGet.mockResolvedValue(card())
    render(<ChangeDetail id="c1" />)
    expect(await screen.findByText("У вас немає права розглядати запити.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Погодити" })).toBeNull()
  })
})
