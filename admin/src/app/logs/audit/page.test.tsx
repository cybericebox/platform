import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ blob: vi.fn(), get: vi.fn(), allowed: true }))
vi.mock("@/api/client", () => ({ apiGet: mocks.get, apiGetBlob: mocks.blob }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/lib/origins", async (original) => ({ ...(await original<object>()), exercisesOrigin: "https://exercises.example.test" }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => mocks.allowed || permission !== "platform.audit.read" }) }))

import Page from "./page"

const ACTOR = "11111111-1111-4111-8111-111111111111"
const EVENT = "22222222-2222-4222-8222-222222222222"
const row = (over: object = {}) => ({ ID: "r1", ActorID: ACTOR, Permission: "events.write", Method: "PATCH", Route: "/api/events/:id", ResponseStatus: 200, CreatedAt: new Date().toISOString(), Targets: [{ Kind: "event", ID: EVENT, Name: "Spring Cup", Exists: true }, { Kind: "team", ID: "t1", Name: "Red Foxes", Exists: false }], ...over })

const FACETS = { Permissions: ["events.read", "users.view"], Routes: [{ Method: "PATCH", Route: "/api/events/:id" }], TargetKinds: ["event", "team"] }
const pageOf = (rows: object[], next = "") => ({ Items: rows, NextCursor: next })

function answer(rows: object[], next = "") {
  mocks.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/users/")) return Promise.resolve({ ID: ACTOR, FirstName: "Олена", LastName: "Коваль", Email: "o@example.test" })
    if (path.startsWith("/api/users?")) return Promise.resolve({ Items: [{ ID: ACTOR, FirstName: "Олена", LastName: "Коваль", Email: "o@example.test" }], Total: 1 })
    if (path.endsWith("/facets")) return Promise.resolve(FACETS)
    return Promise.resolve(pageOf(rows, next))
  })
}

/** "+ Add filter" → the field → its value (a choice) in the editor that opens. */
async function addChoice(field: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: /ui.table.addFilter/ }))
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: new RegExp(field) }))
  fireEvent.click(await screen.findByRole("checkbox", { name: option }))
}

describe("admin audit log page", () => {
  beforeEach(() => { window.history.replaceState(null, "", "/logs/audit/"); mocks.get.mockReset(); mocks.allowed = true; answer([row()]) })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it("lists records with the actor and the target as links", async () => {
    render(<Page />)
    const actor = await screen.findByRole("link", { name: "Олена Коваль" })
    expect(actor).toHaveAttribute("href", `/users/detail?id=${ACTOR}`)
    expect(screen.getByRole("link", { name: "Spring Cup" })).toHaveAttribute("href", `/events/detail?id=${EVENT}`)
    expect(screen.getByText("Red Foxes").closest("a")).toBeNull()
    expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log")
  })

  it("keeps the filters in the address as chips and starts from them", async () => {
    render(<Page />)
    await screen.findByText("Spring Cup")
    await addChoice("admin.audit.filter.status", "admin.audit.filter.status_5xx")
    await waitFor(() => expect(window.location.search).toBe("?f.status=in%3A5xx"))
    cleanup()
    render(<Page />)
    await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith("/api/admin/audit-log?status=5xx"))
    expect(screen.getByRole("button", { name: /ui.table.filterEdit/ })).toBeInTheDocument()
  })

  it("shows nothing without platform.audit.read", () => {
    mocks.allowed = false
    render(<Page />)
    expect(screen.getByText("admin.audit.noAccess")).toBeInTheDocument()
    expect(mocks.get).not.toHaveBeenCalled()
  })

  it("takes several rights and searches by the name of an object", async () => {
    render(<Page />)
    await screen.findByText("Spring Cup")
    await addChoice("admin.audit.col.permission", "events.read")
    // A right the catalog knows is offered in words.
    fireEvent.click(await screen.findByRole("checkbox", { name: "admin.access.right.users_view" }))
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?permission=events.read&permission=users.view"))
    fireEvent.change(screen.getByLabelText("admin.audit.search"), { target: { value: "spring" } })
    await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith("/api/admin/audit-log?permission=events.read&permission=users.view&targetName=spring"))
  })

  it("sends status, method and target filters to the server", async () => {
    render(<Page />)
    await screen.findByText("Spring Cup")
    await addChoice("admin.audit.filter.status", "admin.audit.filter.status_5xx")
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?status=5xx"))
    fireEvent.keyDown(document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    await addChoice("admin.audit.filter.method", "DELETE")
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?method=DELETE&status=5xx"))
    fireEvent.keyDown(document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    await addChoice("admin.audit.filter.kindLabel", "admin.audit.target.team")
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?method=DELETE&status=5xx&targetKind=team"))
  })

  it("has quick filters: errors and today", async () => {
    render(<Page />)
    await screen.findByText("Spring Cup")
    fireEvent.click(screen.getByRole("button", { name: "admin.audit.preset.errors" }))
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?status=5xx"))
    expect(screen.getByRole("button", { name: "admin.audit.preset.errors" })).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(screen.getByRole("button", { name: "admin.audit.preset.today" }))
    await waitFor(() => expect(mocks.get.mock.calls.some(([path]) => String(path).includes("status=5xx") && String(path).includes("from="))).toBe(true))
    fireEvent.click(screen.getByRole("button", { name: "ui.table.resetFilters" }))
    await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith("/api/admin/audit-log"))
  })

  it("goes on and back by cursors, one page at a time, and keeps the place in the address", async () => {
    mocks.get.mockImplementation((path: string) => {
      if (path.startsWith("/api/users")) return Promise.resolve({ ID: ACTOR, FirstName: "О", LastName: "К", Email: "o@example.test" })
      return Promise.resolve(path.includes("cursor=c1") ? pageOf([row({ ID: "r2", Permission: "users.write" })]) : pageOf([row()], "c1"))
    })
    render(<Page />)
    await screen.findByText("Spring Cup")
    fireEvent.click(screen.getByRole("button", { name: "ui.table.next" }))
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?cursor=c1"))
    await waitFor(() => expect(screen.getByRole("button", { name: "ui.table.next" })).toBeDisabled())
    expect(screen.getAllByRole("link", { name: "Spring Cup" })).toHaveLength(1)
    expect(window.location.search).toBe("?page=2&at=c1")
    fireEvent.click(screen.getByRole("button", { name: "ui.table.previous" }))
    await waitFor(() => expect(window.location.search).toBe(""))
  })

  it("keeps the rows while a changed filter loads and ignores the stale answer", async () => {
    render(<Page />)
    await screen.findByText("Spring Cup")
    let resolve: (value: unknown) => void = () => {}
    mocks.get.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
    fireEvent.click(screen.getByRole("button", { name: "admin.audit.preset.errors" }))
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("/api/admin/audit-log?status=5xx"))
    expect(screen.getByText("Spring Cup")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "admin.audit.preset.errors" }))
    await waitFor(() => expect(mocks.get).toHaveBeenLastCalledWith("/api/admin/audit-log"))
    await screen.findByText("Spring Cup")
    resolve(pageOf([row({ ID: "old", Permission: "stale.perm" })]))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText("stale.perm")).not.toBeInTheDocument()
  })

  it("shows the empty state, and a load error with retry", async () => {
    answer([])
    const { unmount } = render(<Page />)
    expect(await screen.findByText("admin.audit.empty")).toBeInTheDocument()
    unmount()
    mocks.get.mockReset()
    let fail = true
    answer([row()])
    const served = mocks.get.getMockImplementation()!
    mocks.get.mockImplementation((path: string) => {
      if (fail && path.startsWith("/api/admin/audit-log") && !path.endsWith("/facets")) { fail = false; return Promise.reject(new Error("boom")) }
      return served(path)
    })
    render(<Page />)
    expect(await screen.findByText("admin.audit.loadError")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "error.load.retry" }))
    await waitFor(() => expect(screen.getByText("Spring Cup")).toBeInTheDocument())
  })

  it("shows the found count, what each request changed (a secret by its name only) and exports the CSV of the filter", async () => {
    mocks.get.mockImplementation((path: string) => path.startsWith("/api/users/")
      ? Promise.resolve({ ID: ACTOR, FirstName: "Олена", LastName: "Коваль", Email: "o@example.test" })
      : Promise.resolve({ Items: [row({ Changes: [{ Field: "Role", Before: "user", After: "admin" }, { Field: "Password", Redacted: true }] })], NextCursor: "", Total: 137 }))
    mocks.blob.mockResolvedValue({ blob: new Blob(["x"]), filename: "audit.csv" })
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn()
    render(<Page />)
    fireEvent.click(await screen.findByRole("button", { name: "admin.audit.detailsOf" }))
    expect(screen.getByText("Role")).toBeInTheDocument()
    expect(screen.getByText("ui.table.totalCount")).toBeInTheDocument()
    expect(screen.getByText("user")).toBeInTheDocument()
    expect(screen.getByText("admin")).toBeInTheDocument()
    expect(screen.getByText("Password")).toBeInTheDocument()
    expect(screen.getByText("admin.audit.changes.hidden")).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("button", { name: "ui.pageMenu" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "ui.pageMenu.export" }))
    await waitFor(() => expect(mocks.blob).toHaveBeenCalledWith("/api/admin/audit-log/export"))
  })
})
