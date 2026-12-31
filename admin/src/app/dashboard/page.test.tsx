import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import Page from "./page"

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/api/client", async (actual) => ({ ...(await actual<typeof import("@/api/client")>()), apiGet: api.get }))
const rights = vi.hoisted(() => ({ denied: new Set<string>() }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => !rights.denied.has(permission) }) }))
vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key}:${JSON.stringify(vars)}` : key }))
vi.mock("echarts-for-react", () => ({ default: () => <div data-testid="echart" /> }))

const wire = {
  Attention: [
    { Kind: "failed_stands", Count: 2, Target: "stands", Items: [{ ID: "s1", Label: "Осінній CTF · Лисиці", Count: 1, At: null }] },
    { Kind: "events_without_reservation", Count: 1, Target: "reservations", Items: [{ ID: "e9", Label: "Весняний CTF", Count: 0, At: null }] },
    { Kind: "open_errors", Count: 1, Target: "errors", Items: [] },
  ],
  CurrentAndUpcoming: [
    { EventID: "e1", Name: "Осінній CTF", Tag: "autumn", StartAt: "2026-11-02T09:00:00Z", FinishAt: null, Running: true, Participants: 40, Teams: 10, StandsReady: 8, StandsTotal: 10 },
    { EventID: "e2", Name: "Квіз", Tag: "quiz", StartAt: "2026-11-05T09:00:00Z", FinishAt: null, Running: false, LifecycleStatus: "published", Participants: 3, Teams: 0, StandsReady: 0, StandsTotal: 0 },
  ],
}
const metric = (Value: number, Previous: number | null = null) => ({ Value, Previous })
const overview = {
  Users: { Total: 1284, New: metric(96), Active: metric(432, 400) },
  Participants: { Registered: metric(356), Approved: metric(331) },
  Activity: { Attempts: metric(5908), Solves: metric(1402) },
  Mail: { Sent: metric(2310), Failed: metric(7) },
  Series: { Activity: [{ Day: "2026-11-01T00:00:00Z", Attempts: 4, Solves: 1 }] },
}
const answer = (summary: unknown) => (path: string) => Promise.resolve(path.startsWith("/api/analytics/") ? overview : summary)
const asked = () => api.get.mock.calls.map(([path]) => String(path))

describe("main page", () => {
  beforeEach(() => {
    rights.denied = new Set()
    api.get.mockReset()
    api.get.mockImplementation(answer(wire))
  })

  it("lists what needs attention as links to the place to fix it", async () => {
    render(<Page />)
    const stands = await screen.findByRole("link", { name: /admin.dashboard.attention.failed_stands/ })
    expect(stands).toHaveAttribute("href", "/laboratory/stands?status=failed")
    expect(screen.getByRole("link", { name: "Осінній CTF · Лисиці" })).toHaveAttribute("href", "/laboratory/stands?status=failed")
    expect(screen.getByRole("link", { name: "Весняний CTF" })).toHaveAttribute("href", "/events/detail?id=e9")
    expect(screen.getByRole("link", { name: /admin.dashboard.attention.open_errors/ })).toHaveAttribute("href", "/logs/errors")
  })

  it("leads the offers that wait to the catalog, where they are decided", async () => {
    api.get.mockImplementation(answer({ ...wire, Attention: [{ Kind: "waiting_proposals", Count: 3, Target: "proposals", Items: [] }] }))
    render(<Page />)
    expect((await screen.findByRole("link", { name: /admin.dashboard.attention.waiting_proposals/ })).getAttribute("href")).toMatch(/^https:\/\/exercises\..+\/proposals$/)
  })

  it("draws no link to a page the person may not open", async () => {
    rights.denied = new Set(["infrastructure.read", "events.read", "analytics.read"])
    render(<Page />)
    expect(await screen.findByText(/admin.dashboard.attention.failed_stands/)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /failed_stands/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Осінній CTF · Лисиці" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Осінній CTF" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.dashboard.allEvents" })).not.toBeInTheDocument()
  })

  it("says that mail is not set up and leads to the mail settings", async () => {
    api.get.mockImplementation(answer({ ...wire, Attention: [{ Kind: "mail_not_set_up", Count: 0, Target: "mail", Items: [] }] }))
    render(<Page />)
    expect(await screen.findByRole("link", { name: /admin.dashboard.attention.mail_not_set_up/ })).toHaveAttribute("href", "/settings/mail")
  })

  it("shows the events of now and soon in a table, with no stands cell for an event without stands", async () => {
    render(<Page />)
    const table = await screen.findByRole("table", { name: "admin.dashboard.nowSoon" })
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["name", "status", "when", "participants", "stands"].map((key) => `admin.events.col.${key}`))
    const [, running, soon] = within(table).getAllByRole("row")
    expect(within(running).getByRole("link", { name: "Осінній CTF" })).toHaveAttribute("href", "/events/detail?id=e1")
    expect(within(running).getByText("8/10")).toBeInTheDocument()
    expect(within(running).getByText("admin.events.lifecycle.started")).toBeInTheDocument()
    expect(within(soon).getByText("admin.events.lifecycle.published")).toBeInTheDocument()
    expect(within(soon).getAllByRole("cell")[4]).toBeEmptyDOMElement()
    expect(screen.getByRole("link", { name: "admin.dashboard.allEvents" })).toHaveAttribute("href", "/events")
  })

  it("shows the numbers of the period and asks again for another one", async () => {
    render(<Page />)
    expect(await screen.findByText("5 908")).toBeInTheDocument()
    expect(screen.getByText('admin.dashboard.period.approved:{"count":"331"}')).toBeInTheDocument()
    expect(screen.getByText("+96")).toBeInTheDocument()
    expect(screen.getByText("+8%")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("radio", { name: "admin.platformAnalytics.period.7d" }))
    await waitFor(() => expect(asked().filter((path) => path.startsWith("/api/analytics/overview?from="))).toHaveLength(2))
  })

  it("neither draws nor asks for the numbers without the right to read analytics", async () => {
    rights.denied = new Set(["analytics.read"])
    render(<Page />)
    await screen.findByRole("link", { name: /failed_stands/ })
    expect(screen.queryByText("admin.dashboard.period.title")).not.toBeInTheDocument()
    expect(asked()).toEqual(["/api/admin/dashboard"])
  })

  it("hides the events the backend did not send and the actions the person may not use", async () => {
    rights.denied = new Set(["events.write", "users.invite", "analytics.read"])
    api.get.mockImplementation(answer({ Attention: [], CurrentAndUpcoming: null }))
    render(<Page />)
    expect(await screen.findByText("admin.dashboard.attentionNone")).toBeInTheDocument()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.dashboard.action.createEvent" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.dashboard.action.invite" })).not.toBeInTheDocument()
  })

  it("offers a retry when the first load fails", async () => {
    rights.denied = new Set(["analytics.read"])
    api.get.mockRejectedValueOnce(new Error("offline"))
    render(<Page />)
    expect(await screen.findByText("admin.dashboard.loadError")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "error.load.retry" }))
    expect(await screen.findByRole("link", { name: /failed_stands/ })).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  })
})
