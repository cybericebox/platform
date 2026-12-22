import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ApiError } from "@/api/client"
import NewEventPage from "./page"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const role = vi.hoisted(() => ({ readsInfrastructure: true }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => permission !== "infrastructure.read" || role.readsInfrastructure }) }))
vi.mock("@/lib/origins", () => ({ eventDomain: "cybericebox-dev.pp.ua", apiOrigin: "" }))
vi.mock("@/api/events/catalog", () => ({ createEvent: vi.fn(), listEventManagers: vi.fn(), getInfrastructureAvailable: vi.fn(), listEventsIndex: vi.fn() }))
vi.mock("@/components/events/EventManagersCard", () => ({ EventManagersCard: ({ eventID }: { eventID: string }) => <div>Managers for {eventID}</div> }))
vi.mock("@/components/ui/date-time-picker", () => ({ DateTimePicker: ({ value, onChange, "aria-label": label }: { value: string; onChange: (value: string) => void; "aria-label": string }) => <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }))

import { createEvent, getInfrastructureAvailable, listEventManagers, listEventsIndex } from "@/api/events/catalog"

describe("new event page", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [], Total: 0, Page: 1, PageSize: 100 })
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(true)
    role.readsInfrastructure = true
  })

  it("shows every schema error beside its own field before making a request", async () => {
    render(<NewEventPage />)
    const name = screen.getByRole("textbox", { name: /admin.events.field.name/ })
    const tag = screen.getByRole("textbox", { name: /admin.events.field.tag/ })
    const end = screen.getByLabelText("admin.events.field.archiveAt")
    fireEvent.change(name, { target: { value: " " } })
    fireEvent.change(tag, { target: { value: "??" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-02T09:00" } })
    fireEvent.change(end, { target: { value: "2026-10-01T09:00" } })
    fireEvent.submit(document.querySelector("form")!)
    for (const control of [name, tag, end]) {
      const group = control.closest('[role="group"]')!
      expect(group).toHaveAttribute("aria-invalid", "true")
      expect(group).toContainElement(document.getElementById(group.getAttribute("aria-describedby")!))
    }
    expect(screen.getAllByRole("alert")).toHaveLength(3)
    expect(createEvent).not.toHaveBeenCalled()
  })

  it("routes the backend duplicate tag error to the tag control", async () => {
    vi.mocked(createEvent).mockRejectedValueOnce(new ApiError(409, { Status: { Code: 41102 } }, undefined, undefined, 41102))
    render(<NewEventPage />)
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Event" } })
    const tag = screen.getByRole("textbox", { name: /admin.events.field.tag/ })
    fireEvent.change(tag, { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent("admin.events.err.exists")
    expect(tag.closest('[role="group"]')).toContainElement(error)
  })

  it("creates an unpublished open-ended event and opens moderator assignment", async () => {
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    vi.mocked(listEventManagers).mockResolvedValue([])
    render(<NewEventPage />)

    expect(screen.getByRole("button", { description: "admin.events.field.nameHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.tagHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.availableFromHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.archiveAtHelp" })).toBeInTheDocument()

    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    await waitFor(() => expect(screen.getByRole("switch", { name: "admin.events.field.infrastructure" })).toBeChecked())
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))

    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Name: "Internal", Tag: "winter", ArchiveAt: null, InfrastructureAllowed: true })))
    expect(await screen.findByText("Managers for event-1")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "admin.events.create.finish" })).toHaveAttribute("href", "/events/detail?id=event-1")
  })

  it("preserves a created event and retries loading its managers after a partial failure", async () => {
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    vi.mocked(listEventManagers).mockRejectedValueOnce(new Error("temporary failure")).mockResolvedValueOnce([])
    render(<NewEventPage />)

    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("admin.events.access.loadError")
    expect(screen.getByRole("link", { name: "admin.events.create.finish" })).toHaveAttribute("href", "/events/detail?id=event-1")
    fireEvent.click(screen.getByRole("button", { name: "error.load.retry" }))
    expect(await screen.findByText("Managers for event-1")).toBeInTheDocument()
    expect(vi.mocked(createEvent)).toHaveBeenCalledTimes(1)
  })

  it("disables infrastructure tasks when infrastructure is not connected", async () => {
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(false)
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    vi.mocked(listEventManagers).mockResolvedValue([])
    render(<NewEventPage />)

    const toggle = screen.getByRole("switch", { name: "admin.events.field.infrastructure" })
    expect(toggle).not.toBeChecked()
    expect(toggle).toBeDisabled()
    expect(await screen.findByText("admin.events.field.infrastructureUnavailable")).toBeInTheDocument()
    expect(toggle).not.toBeChecked()

    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ InfrastructureAllowed: false })))
  })

  // An administrator without infrastructure.read cannot know whether a cluster is connected: nothing is sent and the
  // backend decides, so a platform without a cluster does not refuse the save.
  it("leaves infrastructure to the backend when its state cannot be read", async () => {
    role.readsInfrastructure = false
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    vi.mocked(listEventManagers).mockResolvedValue([])
    render(<NewEventPage />)

    expect(screen.queryByRole("switch", { name: "admin.events.field.infrastructure" })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalled())
    expect(vi.mocked(createEvent).mock.calls[0][0]).not.toHaveProperty("InfrastructureAllowed")
    expect(getInfrastructureAvailable).not.toHaveBeenCalled()
  })

  it("copies the schedule and the infrastructure choice of a chosen event and sends its id", async () => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [{ ID: "src", Tag: "old", Name: "Old CTF", AvailableFrom: "2026-03-01T10:00:00Z", ArchiveAt: null, Status: "active", CreatedAt: "x", UpdatedAt: "x", InfrastructureAllowed: false }], Total: 1, Page: 1, PageSize: 100 })
    vi.mocked(createEvent).mockResolvedValue({ ID: "new", Tag: "fresh", Name: "x", AvailableFrom: "x", ArchiveAt: null, Status: "pending", CreatedAt: "x", UpdatedAt: "x" })
    vi.mocked(listEventManagers).mockResolvedValue([])
    render(<NewEventPage />)
    fireEvent.keyDown(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Old CTF" }))
    fireEvent.change(screen.getByLabelText(/admin.events.field.tag/), { target: { value: "fresh" } })
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Tag: "fresh", CopyFromEventID: "src", InfrastructureAllowed: false })))
  })
})
