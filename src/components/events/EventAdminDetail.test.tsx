import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

const mock = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), managers: vi.fn(), setInfra: vi.fn(), canWrite: true, canReserve: true, me: { ID: "user-1" } as { ID: string } | null }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
const api = vi.hoisted(() => ({ reservation: vi.fn(), archive: vi.fn(), restore: vi.fn(), remove: vi.fn() }))
vi.mock("@/api/resourceCalendar", async (original) => ({ ...await original<typeof import("@/api/resourceCalendar")>(), getEventReservation: api.reservation }))
vi.mock("@/lib/origins", () => ({ eventDomain: "cybericebox-dev.pp.ua", apiOrigin: "", idOrigin: "" }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ me: mock.me, can: (permission: string) => permission === "events.write" ? mock.canWrite : permission === "infrastructure.write" ? mock.canReserve : true }) }))
vi.mock("@/api/events/catalog", () => ({ getEventSchedule: vi.fn().mockResolvedValue({ Configured: false, StartAt: null, FinishAt: null }), getEvent: mock.get, updateEvent: mock.update, listEventManagers: mock.managers, setEventInfrastructure: mock.setInfra, archiveEvent: api.archive, restoreEvent: api.restore, deleteEvent: api.remove }))
vi.mock("@/components/resources/ReservationEditor", () => ({ ReservationEditor: ({ target, onClose }: { target: { name: string } | null; onClose: () => void }) => target ? <div role="dialog">editor:{target.name}<button type="button" onClick={onClose}>close-editor</button></div> : null }))
vi.mock("@/components/events/EventAnalyticsTab", () => ({ EventAnalyticsTab: ({ eventID, tag, canOpenJournal }: { eventID: string; tag: string; canOpenJournal: boolean }) => <div>analytics:{eventID}:{tag}:{String(canOpenJournal)}</div> }))
vi.mock("@/components/events/EventParticipantsCard", () => ({ EventParticipantsCard: ({ editable }: { editable: boolean }) => <div data-testid="participants" data-editable={String(editable)}>participants</div> }))
vi.mock("@/components/events/EventManagersCard", () => ({ EventManagersCard: ({ editable }: { editable: boolean }) => <div>access:{String(editable)}</div> }))
vi.mock("@/components/ui/date-time-picker", () => ({ DateTimePicker: ({ value, onChange, "aria-label": label }: { value: string; onChange: (value: string) => void; "aria-label": string }) => <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }))

import { ApiError } from "@/api/client"
import { CODE_NO_RESERVATION } from "@/lib/resourceCalendar"
import { EventAdminDetail } from "./EventAdminDetail"
import { toast } from "@/components/ui/toast"

const event = {
  ID: "event-1", Tag: "spring", Name: "Spring CTF", Status: "pending" as const,
  AvailableFrom: "2026-10-01T09:00:00Z", ArchiveAt: "2026-10-08T09:00:00Z", CreatedAt: "", UpdatedAt: "",
}

describe("EventAdminDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mock.canWrite = true
    mock.me = { ID: "user-1" }
    mock.get.mockResolvedValue(event)
    mock.managers.mockResolvedValue([])
    api.reservation.mockRejectedValue(new ApiError(404, null, "none", undefined, CODE_NO_RESERVATION))
    window.history.replaceState(null, "", "/")
  })

  const infra = { ...event, InfrastructureAllowed: true }
  const reserved = { Reservation: { Size: { CPUMillicores: 1000, MemoryBytes: 2 * 1024 ** 3 }, From: "2026-10-01T09:00:00Z", To: "2026-10-02T09:00:00Z" }, Conflicts: null, Saved: true }

  it("says that no resources are allocated and opens the reservation editor from there", async () => {
    mock.get.mockResolvedValue(infra)
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByText("admin.events.reservation.none")).toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "admin.resources.editor.open" }))
    expect(screen.getByRole("dialog")).toHaveTextContent("editor:Spring CTF")
  })

  it("shows the allocated amount and period in one line", async () => {
    mock.get.mockResolvedValue(infra)
    api.reservation.mockResolvedValue(reserved)
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByText("admin.events.reservation.allocated")).toBeInTheDocument()
    expect(screen.queryByText("admin.events.reservation.none")).not.toBeInTheDocument()
  })

  it("says nothing about resources on an archived event", async () => {
    mock.get.mockResolvedValue({ ...infra, Status: "archived" })
    render(<EventAdminDetail id="event-1" />)
    await screen.findByText("access:false")
    expect(screen.queryByTestId("event-reservation")).not.toBeInTheDocument()
    expect(api.reservation).not.toHaveBeenCalled()
  })

  it("opens a just created event with the reservation editor, and forgets that once it is closed", async () => {
    mock.get.mockResolvedValue(infra)
    window.history.replaceState(null, "", "/events/detail?id=event-1&reserve=1")
    render(<EventAdminDetail id="event-1" initialReserve />)
    fireEvent.click(await screen.findByRole("button", { name: "close-editor" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(window.location.search).toBe("?id=event-1")
  })

  it("shows only the state to someone who may not reserve", async () => {
    mock.canReserve = false
    mock.get.mockResolvedValue(infra)
    render(<EventAdminDetail id="event-1" initialReserve />)
    expect(await screen.findByText("admin.events.reservation.none")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.resources.editor.open" })).not.toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    mock.canReserve = true
  })

  it("keeps participants and organisers of an archived event read only", async () => {
    mock.get.mockResolvedValue({ ...event, Status: "archived" })
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByText("access:false")).toBeInTheDocument()
    expect(screen.getByTestId("participants")).toHaveAttribute("data-editable", "false")
  })

  const openMenu = async () => fireEvent.keyDown(await screen.findByRole("button", { name: "admin.events.action.more" }), { key: "ArrowDown" })

  it("archives from the card with the list's dialog and rereads the event", async () => {
    api.archive.mockResolvedValue(event)
    render(<EventAdminDetail id="event-1" />)
    await openMenu()
    fireEvent.click(await screen.findByRole("menuitem", { name: "admin.events.action.archive" }))
    mock.get.mockResolvedValue({ ...event, Status: "archived" })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.archive.confirm" }))
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith("event-1"))
    expect(await screen.findByText("access:false")).toBeInTheDocument()
  })

  it("restores an archived event from the card", async () => {
    mock.get.mockResolvedValue({ ...event, Status: "archived" })
    api.restore.mockResolvedValue({ TimesLost: false })
    render(<EventAdminDetail id="event-1" />)
    await openMenu()
    fireEvent.click(await screen.findByRole("menuitem", { name: "admin.events.action.restore" }))
    fireEvent.click(screen.getByRole("button", { name: "admin.events.restore.confirm" }))
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith("event-1"))
  })

  it("deletes from the card after the name is typed and goes back to the list", async () => {
    api.remove.mockResolvedValue(undefined)
    render(<EventAdminDetail id="event-1" />)
    await openMenu()
    fireEvent.click(await screen.findByRole("menuitem", { name: "admin.events.action.delete" }))
    fireEvent.change(screen.getByLabelText("admin.events.delete.nameLabel"), { target: { value: "Spring CTF" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.delete.confirm" }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events"))
  })

  it("loads the event record and its separate access section", async () => {
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByDisplayValue("Spring CTF")).toBeInTheDocument()
    expect(screen.getByDisplayValue("spring")).toBeInTheDocument()
    expect(screen.getByText("access:true")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /admin.events.action.openSite/ })).toHaveAttribute("href", "https://spring.cybericebox-dev.pp.ua")
    expect(screen.getByRole("button", { description: "admin.events.field.nameHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.tagHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.availableFromHelp" })).toBeInTheDocument()
    const nameHelp = screen.getByRole("button", { description: "admin.events.field.nameHelp" })
    fireEvent.mouseEnter(nameHelp)
    expect(await screen.findByRole("tooltip")).toBeInTheDocument()
    fireEvent.mouseLeave(nameHelp)
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument())
    expect(mock.get).toHaveBeenCalledWith("event-1")
    expect(mock.managers).toHaveBeenCalledWith("event-1")
  })

  it("turns infrastructure on before publication after a confirmation", async () => {
    mock.get.mockResolvedValue({ ...event, LifecycleStatus: "not_published", InfrastructureAllowed: false })
    mock.setInfra.mockResolvedValue({ ...event, InfrastructureAllowed: true, UpdatedAt: "later" })
    const success = vi.spyOn(toast, "success")
    render(<EventAdminDetail id="event-1" />)
    const toggle = await screen.findByRole("switch", { name: "admin.events.field.infrastructure" })
    expect(toggle).toBeEnabled()
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(screen.getByRole("button", { description: "admin.events.field.infrastructureHelp" })).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(mock.setInfra).not.toHaveBeenCalled()
    expect(await screen.findByText("admin.events.infra.confirmOnTitle")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.infra.confirmOn" }))
    await waitFor(() => expect(mock.setInfra).toHaveBeenCalledWith("event-1", true))
    await waitFor(() => expect(success).toHaveBeenCalledWith("admin.events.infra.savedOn"))
    await waitFor(() => expect(screen.getByRole("switch", { name: "admin.events.field.infrastructure" })).toHaveAttribute("aria-checked", "true"))
  })

  it("cancelling the confirmation changes nothing", async () => {
    mock.get.mockResolvedValue({ ...event, InfrastructureAllowed: true })
    render(<EventAdminDetail id="event-1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "admin.events.field.infrastructure" }))
    expect(await screen.findByText("admin.events.infra.confirmOffTitle")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "confirm.cancel" }))
    expect(mock.setInfra).not.toHaveBeenCalled()
    expect(screen.getByRole("switch", { name: "admin.events.field.infrastructure" })).toHaveAttribute("aria-checked", "true")
  })

  it("keeps the dialog open with the reason when the server refuses", async () => {
    mock.get.mockResolvedValue({ ...event, InfrastructureAllowed: true })
    mock.setInfra.mockRejectedValue(new Error("refused"))
    render(<EventAdminDetail id="event-1" />)
    fireEvent.click(await screen.findByRole("switch", { name: "admin.events.field.infrastructure" }))
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.infra.confirmOff" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("admin.events.err.generic")
    expect(screen.getByText("admin.events.infra.confirmOffTitle")).toBeInTheDocument()
  })

  it("locks the switch after publication and explains why in a tooltip", async () => {
    mock.get.mockResolvedValue({ ...event, LifecycleStatus: "published", InfrastructureAllowed: true })
    render(<EventAdminDetail id="event-1" />)
    const toggle = await screen.findByRole("switch", { name: "admin.events.field.infrastructure" })
    expect(toggle).toBeDisabled()
    expect(toggle).toHaveAttribute("aria-checked", "true")
    fireEvent.mouseEnter(toggle.parentElement as HTMLElement)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("admin.events.infra.locked")
  })

  it("keeps the switch read-only without events.write", async () => {
    mock.canWrite = false
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByRole("switch", { name: "admin.events.field.infrastructure" })).toBeDisabled()
  })

  it("keeps the event editable when loading managers fails and lets the user retry access", async () => {
    mock.managers.mockRejectedValueOnce(new Error("temporary failure")).mockResolvedValueOnce([])
    render(<EventAdminDetail id="event-1" />)

    expect(await screen.findByDisplayValue("Spring CTF")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent("admin.events.access.loadError")

    fireEvent.click(screen.getByRole("button", { name: "error.load.retry" }))
    await waitFor(() => expect(screen.queryByText("admin.events.access.loadError")).not.toBeInTheDocument())
    expect(mock.managers).toHaveBeenCalledTimes(2)
  })

  it("shows the not-found screen without a retry for a missing event", async () => {
    mock.get.mockRejectedValue(Object.assign(new Error("not found"), { status: 404 }))
    render(<EventAdminDetail id="missing" />)
    expect(await screen.findByText("admin.events.notFound")).toBeInTheDocument()
    expect(screen.queryByText("admin.events.loadError")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "error.load.retry" })).not.toBeInTheDocument()
  })

  it("shows an error instead of loading forever when the route has no event id", () => {
    render(<EventAdminDetail id="" />)
    expect(screen.getByRole("alert")).toHaveTextContent("admin.events.loadError")
    expect(mock.get).not.toHaveBeenCalled()
  })

  it("updates the platform name, tag and window through the platform event API", async () => {
    mock.update.mockResolvedValue({ ...event, Name: "Autumn CTF", Tag: "autumn" })
    const success = vi.spyOn(toast, "success")
    render(<EventAdminDetail id="event-1" />)
    await screen.findByDisplayValue("Spring CTF")
    expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeDisabled()
    fireEvent.change(await screen.findByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Autumn CTF" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "autumn" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    // a changed tag changes the site address: nothing is saved before the confirmation
    expect(mock.update).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.tagChange.confirm" }))
    await waitFor(() => expect(mock.update).toHaveBeenCalledWith("event-1", expect.objectContaining({ Name: "Autumn CTF", Tag: "autumn" })))
    await waitFor(() => expect(success).toHaveBeenCalledWith("admin.events.details.saved"))
    await waitFor(() => expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeDisabled())
  })

  it("saves a name change without asking about the address", async () => {
    mock.update.mockResolvedValue({ ...event, Name: "Autumn CTF" })
    render(<EventAdminDetail id="event-1" />)
    fireEvent.change(await screen.findByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Autumn CTF" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(mock.update).toHaveBeenCalled())
    expect(screen.queryByRole("button", { name: "admin.events.tagChange.confirm" })).not.toBeInTheDocument()
  })

  it("shows the summary with the counts and the participants block", async () => {
    mock.get.mockResolvedValue({ ...event, ParticipantsCount: 40, TeamsCount: 10, StandsReady: 8, StandsTotal: 10 })
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByText("8 / 10")).toBeInTheDocument()
    expect(screen.getByText("40")).toBeInTheDocument()
    expect(screen.getByText("participants")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /admin.events.summary.panel/ })).toHaveAttribute("href", expect.stringContaining("https://spring.cybericebox-dev.pp.ua/manage"))
  })

  it("does not submit equivalent names and retains a new name edit after an older save", async () => {
    let resolve!: (value: typeof event) => void
    mock.update.mockReturnValue(new Promise((done) => { resolve = done }))
    render(<EventAdminDetail id="event-1" />)
    const name = await screen.findByDisplayValue("Spring CTF")
    fireEvent.change(name, { target: { value: " Spring CTF " } })
    expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeDisabled()
    fireEvent.submit(name.closest("form")!)
    expect(mock.update).not.toHaveBeenCalled()
    fireEvent.change(name, { target: { value: "First name" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    fireEvent.change(name, { target: { value: "Newer name" } })
    resolve({ ...event, Name: "First name" })
    await waitFor(() => expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeEnabled())
    expect(name).toHaveValue("Newer name")
    fireEvent.change(name, { target: { value: "First name" } })
    expect(screen.getByRole("button", { name: "admin.events.dialog.submit" })).toBeDisabled()
  })

  it("keeps platform fields and access read-only for admins without events.write", async () => {
    mock.canWrite = false
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByDisplayValue("Spring CTF")).toBeDisabled()
    expect(screen.getByDisplayValue("spring")).toBeDisabled()
    expect(screen.queryByRole("button", { name: "admin.events.dialog.submit" })).not.toBeInTheDocument()
    expect(screen.getByText("access:false")).toBeInTheDocument()
  })

  it("keeps the details and access under 'Overview' and opens 'Analytics' as a second tab", async () => {
    render(<EventAdminDetail id="event-1" />)
    expect(await screen.findByDisplayValue("Spring CTF")).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "admin.events.tabs.overview" })).toHaveAttribute("aria-selected", "true")
    expect(screen.queryByText(/^analytics:/)).not.toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.analytics" }))
    expect(await screen.findByText(/^analytics:event-1:spring:/)).toBeInTheDocument()
    expect(screen.queryByDisplayValue("Spring CTF")).not.toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.overview" }))
    expect(await screen.findByDisplayValue("Spring CTF")).toBeInTheDocument()
  })

  it("keeps the selected tab in the address and reopens 'Analytics' from it", async () => {
    render(<EventAdminDetail id="event-1" initialTab="analytics" />)
    expect(await screen.findByText(/^analytics:event-1:spring:/)).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.overview" }))
    expect(window.location.search).not.toContain("tab=")
    fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.analytics" }))
    expect(window.location.search).toContain("tab=analytics")
    window.history.replaceState(null, "", "/")
  })

  it("offers the attempts journal only to the event's assigned owner or manager", async () => {
    const open = async () => {
      render(<EventAdminDetail id="event-1" />)
      await screen.findByDisplayValue("Spring CTF")
      await waitFor(() => expect(mock.managers).toHaveBeenCalled())
      await screen.findByText("access:true")
      fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.analytics" }))
    }
    mock.managers.mockResolvedValue([{ UserID: "user-1", Role: 1, CreatedAt: "" }])
    await open()
    expect(await screen.findByText("analytics:event-1:spring:true")).toBeInTheDocument()
  })

  it.each([
    ["a viewer of the event", [{ UserID: "user-1", Role: 2, CreatedAt: "" }]],
    ["someone else's assignment", [{ UserID: "other", Role: 0, CreatedAt: "" }]],
    ["no assignment", []],
  ])("hides the journal for %s", async (_name, list) => {
    mock.managers.mockResolvedValue(list)
    render(<EventAdminDetail id="event-1" />)
    await screen.findByText("access:true")
    fireEvent.mouseDown(screen.getByRole("tab", { name: "admin.events.tabs.analytics" }))
    expect(await screen.findByText("analytics:event-1:spring:false")).toBeInTheDocument()
  })
})
