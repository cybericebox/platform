import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ApiError } from "@/api/client"
import { EventWizard } from "./EventWizard"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const role = vi.hoisted(() => ({ readsInfrastructure: true, writesInfrastructure: true }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => permission === "infrastructure.write" ? role.writesInfrastructure : !permission.startsWith("infrastructure.") || role.readsInfrastructure }) }))
vi.mock("@/lib/origins", () => ({ eventDomain: "cybericebox-dev.pp.ua", apiOrigin: "" }))
vi.mock("@/api/events/catalog", () => ({ createEvent: vi.fn(), getInfrastructureAvailable: vi.fn(), listEventsIndex: vi.fn() }))
vi.mock("@/components/ui/date-time-picker", () => ({ DateTimePicker: ({ value, onChange, "aria-label": label }: { value: string; onChange: (value: string) => void; "aria-label": string }) => <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }))

import { createEvent, getInfrastructureAvailable, listEventsIndex } from "@/api/events/catalog"

const created = vi.fn()
const text = (name: RegExp) => screen.getByRole("textbox", { name })
const type = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } })
const next = () => fireEvent.click(screen.getByRole("button", { name: "ui.wizard.next" }))
const submit = () => fireEvent.click(screen.getByRole("button", { name: "admin.events.create.submit" }))
const from = () => screen.getByLabelText("admin.events.field.availableFrom")
const until = () => screen.getByLabelText("admin.events.field.archiveAt")
const open = () => render(<EventWizard onClose={vi.fn()} onCreated={created} />)
const saved = { ID: "event-1", Name: "Internal", Tag: "winter", ArchiveAt: null, AvailableFrom: "2030-10-01T09:00:00Z", Status: "pending" as const, CreatedAt: "", UpdatedAt: "" }

/** Fills the steps up to the last one. */
function fill({ name = "Internal", at = "2030-10-01T09:00" } = {}) {
  if (name) type(text(/admin.events.field.name/), name)
  type(text(/admin.events.field.tag/), "winter")
  next()
  if (at) type(from(), at)
  next()
  type(text(/admin.events.head.title/), "head@example.com")
}

describe("new event wizard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [], Total: 0, Page: 1, PageSize: 100 })
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(true)
    vi.mocked(createEvent).mockResolvedValue(saved)
    role.readsInfrastructure = true
    role.writesInfrastructure = true
  })

  it("keeps the person on a step until its fields are right, with each error beside its field", () => {
    open()
    type(text(/admin.events.field.tag/), "??")
    next()
    for (const control of [text(/admin.events.field.name/), text(/admin.events.field.tag/)]) {
      const group = control.closest('[role="group"]')!
      expect(group).toHaveAttribute("aria-invalid", "true")
      expect(group).toContainElement(document.getElementById(group.getAttribute("aria-describedby")!))
    }
    // The errors of the steps ahead are not told yet.
    expect(screen.getAllByRole("alert")).toHaveLength(2)
    type(text(/admin.events.field.name/), "Event")
    type(text(/admin.events.field.tag/), "winter")
    next()
    next()
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    type(from(), "2020-10-01T09:00")
    type(until(), "2020-11-01T09:00")
    next()
    expect(screen.getByRole("alert")).toHaveTextContent("admin.events.create.archiveAtPast")
    type(until(), "")
    next()
    submit()
    expect(screen.getByRole("alert")).toHaveTextContent("admin.events.head.emailInvalid")
    expect(createEvent).not.toHaveBeenCalled()
  })

  it("goes back to the tag when the server says it is taken", async () => {
    vi.mocked(createEvent).mockRejectedValueOnce(new ApiError(409, { Status: { Code: 41102 } }, undefined, undefined, 41102))
    open()
    fill()
    submit()
    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent("admin.events.err.exists")
    expect(text(/admin.events.field.tag/).closest('[role="group"]')).toContainElement(error)
    expect(text(/admin.events.field.name/)).toHaveValue("Internal")
  })

  it("creates an open-ended event with its owner", async () => {
    open()
    expect(screen.getByRole("button", { description: "admin.events.field.nameHelp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { description: "admin.events.field.tagHelp" })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("switch", { name: "admin.events.field.infrastructure" })).toBeChecked())
    fill()
    submit()
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Name: "Internal", Tag: "winter", ArchiveAt: null, InfrastructureAllowed: true, HeadEmail: "head@example.com" })))
    await waitFor(() => expect(created).toHaveBeenCalledWith(saved))
  })

  it("leads to adding an agent only someone who may, and tells the others who does", async () => {
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(false)
    const { unmount } = open()
    expect(await screen.findByRole("link", { name: "admin.agents.add" })).toHaveAttribute("href", "/laboratory/clusters?add=1")
    unmount()
    role.writesInfrastructure = false
    open()
    expect(await screen.findByText(/infrastructureAskAdmin/)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.agents.add" })).not.toBeInTheDocument()
  })

  it("creates without infrastructure when no cluster is connected", async () => {
    vi.mocked(getInfrastructureAvailable).mockResolvedValue(false)
    open()
    expect(await screen.findByText("admin.events.field.infrastructureUnavailable")).toBeInTheDocument()
    const toggle = screen.getByRole("switch", { name: "admin.events.field.infrastructure" })
    expect(toggle).not.toBeChecked()
    expect(toggle).toBeDisabled()
    fill()
    submit()
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ InfrastructureAllowed: false })))
  })

  // An administrator without infrastructure.read cannot know whether a cluster is connected: nothing is sent and the
  // backend decides, so a platform without a cluster does not refuse the save.
  it("leaves infrastructure to the backend when its state cannot be read", async () => {
    role.readsInfrastructure = false
    open()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
    fill()
    submit()
    await waitFor(() => expect(createEvent).toHaveBeenCalled())
    expect(vi.mocked(createEvent).mock.calls[0][0]).not.toHaveProperty("InfrastructureAllowed")
    expect(getInfrastructureAvailable).not.toHaveBeenCalled()
  })

  const source = (AvailableFrom: string, ArchiveAt: string | null) => ({ ID: "src", Tag: "old", Name: "Old CTF", AvailableFrom, ArchiveAt, Status: "active" as const, CreatedAt: "x", UpdatedAt: "x", InfrastructureAllowed: false })
  const pick = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
    fireEvent.click(await screen.findByRole("radio", { name: "Old CTF" }))
  }

  it.each([["passed", "2020-03-01T10:00:00Z", "2020-04-01T10:00:00Z", false], ["still ahead", "2030-03-01T10:00:00Z", "2030-04-01T10:00:00Z", true]])("copies the dates of the source only when they are ahead (%s)", async (_name, start, end, copied) => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source(start, end)], Total: 1, Page: 1, PageSize: 20 })
    open()
    await pick()
    type(text(/admin.events.field.tag/), "fresh")
    next()
    for (const field of [from(), until()]) {
      if (copied) expect(field).not.toHaveValue("")
      else expect(field).toHaveValue("")
    }
  })

  it("sends the id of the copied event and its infrastructure choice", async () => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source("2030-03-01T10:00:00Z", null)], Total: 1, Page: 1, PageSize: 20 })
    open()
    await pick()
    fill({ name: "", at: "" })
    submit()
    await waitFor(() => expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ Tag: "winter", CopyFromEventID: "src", InfrastructureAllowed: false })))
  })

  it("searches the source events on the server", async () => {
    vi.mocked(listEventsIndex).mockImplementation(async (query) => ({ Items: query.search === "autumn" ? [{ ...source("2030-03-01T10:00:00Z", null), ID: "far", Name: "Autumn CTF" }] : [source("2030-03-01T10:00:00Z", null)], Total: 101, Page: 1, PageSize: 20 }))
    open()
    fireEvent.click(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
    type(screen.getByRole("searchbox", { name: "admin.events.search" }), "autumn")
    expect(await screen.findByRole("radio", { name: "Autumn CTF" })).toBeInTheDocument()
    expect(listEventsIndex).toHaveBeenLastCalledWith(expect.objectContaining({ search: "autumn" }))
  })

  it.each([
    ["names the tasks beside the source", { modules: ["Web 1", "Crypto"] }, true],
    ["without names says it as any other error", undefined, false],
  ] as const)("a copy refused for its tasks %s", async (_name, Context, named) => {
    vi.mocked(listEventsIndex).mockResolvedValue({ Items: [source("2030-03-01T10:00:00Z", null)], Total: 1, Page: 1, PageSize: 20 })
    vi.mocked(createEvent).mockRejectedValueOnce(new ApiError(403, { Status: { Code: 61811, Context } }, undefined, undefined, 61811))
    open()
    await pick()
    fill({ name: "", at: "" })
    submit()
    const error = await screen.findByRole("alert")
    if (!named) return expect(text(/admin.events.head.title/)).toBeInTheDocument()
    expect(error).toHaveTextContent("admin.events.create.copyModulesRefused")
    // The step is shown again and its picker reads the events anew: it appears a moment after the error.
    expect(error.closest('[role="group"]')).toContainElement(await screen.findByRole("button", { name: "admin.events.create.copyFrom" }))
  })
})
