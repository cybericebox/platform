import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ApiError } from "@/api/client"
import NewEventPage from "./page"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const role = vi.hoisted(() => ({ readsInfrastructure: true }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => !permission.startsWith("infrastructure.") || role.readsInfrastructure }) }))
vi.mock("@/lib/origins", () => ({ eventDomain: "cybericebox-dev.pp.ua", apiOrigin: "" }))
vi.mock("@/api/events/catalog", () => ({ createEvent: vi.fn(), getInfrastructureAvailable: vi.fn(), listEventsIndex: vi.fn() }))
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/components/ui/date-time-picker", () => ({ DateTimePicker: ({ value, onChange, "aria-label": label }: { value: string; onChange: (value: string) => void; "aria-label": string }) => <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }))

import { createEvent, getInfrastructureAvailable, listEventsIndex } from "@/api/events/catalog"

const fillHead = () => fireEvent.change(screen.getByRole("textbox", { name: /admin.events.head.title/ }), { target: { value: "head@example.com" } })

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
    // The head of the event is required too.
    expect(screen.getAllByRole("alert")).toHaveLength(4)
    expect(createEvent).not.toHaveBeenCalled()
  })

  it("routes the backend duplicate tag error to the tag control", async () => {
    vi.mocked(createEvent).mockRejectedValueOnce(new ApiError(409, { Status: { Code: 41102 } }, undefined, undefined, 41102))
    render(<NewEventPage />)
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Event" } })
    const tag = screen.getByRole("textbox", { name: /admin.events.field.tag/ })
    fireEvent.change(tag, { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent("admin.events.err.exists")
    expect(tag.closest('[role="group"]')).toContainElement(error)
  })

  it("creates an unpublished open-ended event with its head and opens it", async () => {
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    render(<NewEventPage />)

    expect(screen.getByRole("button", { description: "admin.events.field.nameHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.tagHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.availableFromHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.archiveAtHelp" })).toBeInTheDocument()

    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    await waitFor(() => expect(screen.getByRole("switch", { name: "admin.events.field.infrastructure" })).toBeChecked())
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))

    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Name: "Internal", Tag: "winter", ArchiveAt: null, InfrastructureAllowed: true, HeadEmail: "head@example.com" })))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/events/detail?id=event-1"))
  })

  it("disables infrastructure tasks when infrastructure is not connected", async () => {
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(false)
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    render(<NewEventPage />)

    const toggle = screen.getByRole("switch", { name: "admin.events.field.infrastructure" })
    expect(toggle).not.toBeChecked()
    expect(toggle).toBeDisabled()
    expect(await screen.findByText("admin.events.field.infrastructureUnavailable")).toBeInTheDocument()
    expect(toggle).not.toBeChecked()

    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ InfrastructureAllowed: false })))
  })

  // An administrator without infrastructure.read cannot know whether a cluster is connected: nothing is sent and the
  // backend decides, so a platform without a cluster does not refuse the save.
  it("leaves infrastructure to the backend when its state cannot be read", async () => {
    role.readsInfrastructure = false
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2026-10-01T09:00:00Z", Status: "pending", CreatedAt: "", UpdatedAt: "" })
    render(<NewEventPage />)

    expect(screen.queryByRole("switch", { name: "admin.events.field.infrastructure" })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Internal" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2026-10-01T09:00" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalled())
    expect(vi.mocked(createEvent).mock.calls[0][0]).not.toHaveProperty("InfrastructureAllowed")
    expect(getInfrastructureAvailable).not.toHaveBeenCalled()
  })

  it("copies the schedule and the infrastructure choice of a chosen event and sends its id", async () => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [{ ID: "src", Tag: "old", Name: "Old CTF", AvailableFrom: "2026-03-01T10:00:00Z", ArchiveAt: null, Status: "active", CreatedAt: "x", UpdatedAt: "x", InfrastructureAllowed: false }], Total: 1, Page: 1, PageSize: 100 })
    vi.mocked(createEvent).mockResolvedValue({ ID: "new", Tag: "fresh", Name: "x", AvailableFrom: "x", ArchiveAt: null, Status: "pending", CreatedAt: "x", UpdatedAt: "x" })
    render(<NewEventPage />)
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
    fireEvent.click(await screen.findByRole("radio", { name: "Old CTF" }))
    // The dates of the source have passed: they are not copied.
    expect(screen.getByLabelText("admin.events.field.availableFrom")).toHaveValue("")
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2027-10-01T09:00" } })
    fireEvent.change(screen.getByLabelText(/admin.events.field.tag/), { target: { value: "fresh" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Tag: "fresh", CopyFromEventID: "src", InfrastructureAllowed: false })))
  })

  const source = (AvailableFrom: string, ArchiveAt: string | null) => ({ ID: "src", Tag: "old", Name: "Old CTF", AvailableFrom, ArchiveAt, Status: "active" as const, CreatedAt: "x", UpdatedAt: "x" })
  const pick = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
    fireEvent.click(await screen.findByRole("radio", { name: "Old CTF" }))
  }

  it("does not copy the dates of the source that have passed", async () => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source("2020-03-01T10:00:00Z", "2020-04-01T10:00:00Z")], Total: 1, Page: 1, PageSize: 20 })
    render(<NewEventPage />)
    await pick()
    expect(screen.getByLabelText("admin.events.field.availableFrom")).toHaveValue("")
    expect(screen.getByLabelText("admin.events.field.archiveAt")).toHaveValue("")
  })

  it("copies the dates of the source that are still ahead", async () => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source("2030-03-01T10:00:00Z", "2030-04-01T10:00:00Z")], Total: 1, Page: 1, PageSize: 20 })
    render(<NewEventPage />)
    await pick()
    expect(screen.getByLabelText("admin.events.field.availableFrom")).not.toHaveValue("")
    expect(screen.getByLabelText("admin.events.field.archiveAt")).not.toHaveValue("")
  })

  it("searches the source events on the server", async () => {
    vi.mocked(listEventsIndex).mockImplementation(async (query) => ({ Items: query.search === "autumn" ? [{ ...source("2030-03-01T10:00:00Z", null), ID: "far", Name: "Autumn CTF" }] : [source("2030-03-01T10:00:00Z", null)], Total: 101, Page: 1, PageSize: 20 }))
    render(<NewEventPage />)
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
    fireEvent.change(screen.getByRole("searchbox", { name: "admin.events.search" }), { target: { value: "autumn" } })
    expect(await screen.findByRole("radio", { name: "Autumn CTF" })).toBeInTheDocument()
    expect(listEventsIndex).toHaveBeenLastCalledWith(expect.objectContaining({ search: "autumn" }))
  })

  it.each([
    ["names the modules beside the source", { modules: ["Web 1", "Crypto"] }, "admin.events.create.copyModulesRefused"],
    ["without names says it as any other error", undefined, null],
  ] as const)("a copy refused for its modules %s", async (_name, Context, shown) => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source("2030-03-01T10:00:00Z", null)], Total: 1, Page: 1, PageSize: 20 })
    vi.mocked(createEvent).mockRejectedValueOnce(new ApiError(403, { Status: { Code: 61811, Context } }, undefined, undefined, 61811))
    render(<NewEventPage />)
    await pick()
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(createEvent).toHaveBeenCalled())
    if (!shown) return expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent(shown)
    expect(error.closest('[role="group"]')).toContainElement(screen.getByRole("button", { name: "admin.events.create.copyFrom" }))
  })

  it("refuses an archive date that has passed before asking the server", async () => {
    render(<NewEventPage />)
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Event" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2020-10-01T09:00" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.archiveAt"), { target: { value: "2020-11-01T09:00" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("admin.events.create.archiveAtPast")
    expect(createEvent).not.toHaveBeenCalled()
  })

  it.each([[true, "&reserve=1"], [false, ""]])("opens the card with the reservation editor when the event has infrastructure (%s)", async (InfrastructureAllowed, suffix) => {
    vi.mocked(createEvent).mockResolvedValue({ ID: "event-1", Name: "x", Tag: "winter", ArchiveAt: null, AvailableFrom: "x", Status: "pending", CreatedAt: "", UpdatedAt: "", InfrastructureAllowed })
    render(<NewEventPage />)
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.name/ }), { target: { value: "Event" } })
    fireEvent.change(screen.getByRole("textbox", { name: /admin.events.field.tag/ }), { target: { value: "winter" } })
    fireEvent.change(screen.getByLabelText("admin.events.field.availableFrom"), { target: { value: "2030-10-01T09:00" } })
    fillHead()
    fireEvent.click(screen.getByRole("button", { name: "admin.events.dialog.submit" }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/events/detail?id=event-1${suffix}`))
  })
})
