import { BRAIN_RIGHT } from "@/api/brain"
import { NOTIFICATION_PAGES } from "@ui/notifications/menu"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Sidebar } from "./Sidebar"

const nav = vi.hoisted(() => ({ path: "/events" }))
const pendingElevations = vi.hoisted(() => ({ count: 0 }))
vi.mock("@/lib/usePendingRequests", () => ({ usePendingRequests: () => pendingElevations.count }))
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }))
const rights = vi.hoisted(() => ({ infrastructure: true, settings: false, denied: new Set<string>() }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => (permission !== "platform.settings.read" || rights.settings) && !rights.denied.has(permission) && (permission !== "infrastructure.read" || rights.infrastructure) }) }))
const accessRights = vi.hoisted(() => ({ held: new Set<string>() }))
vi.mock("@/lib/access", () => ({ useAccess: () => ({ has: (right: string) => accessRights.held.has(right) }) }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/components/brand/Logo", () => ({ Logo: () => <span>crest</span> }))
vi.mock("@/lib/origins", () => ({ apiOrigin: "https://api.example.org", idOrigin: "https://id.example.org", exercisesOrigin: "https://exercises.cybericebox.local", eventDomain: "example.org", platformHosts: ["example.org", "api.example.org", "id.example.org", "admin.example.org", "exercises.example.org"] }))

describe("admin sidebar", () => {
  beforeEach(() => { rights.infrastructure = true; rights.settings = false; rights.denied = new Set(); accessRights.held = new Set(); nav.path = "/events" })
  it("links to available administration sections and respects permissions", () => {
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.events" })).toHaveAttribute("href", "/events")
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.labs" }))
    expect(screen.getByRole("link", { name: "admin.nav.labs" })).toHaveAttribute("href", "/laboratory/stands")
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.logs" }))
    expect(screen.getByRole("link", { name: "admin.nav.audit" })).toHaveAttribute("href", "/logs/audit")
    const exercises = screen.getByRole("link", { name: /admin\.nav\.exercises/ })
    // The catalog opens with return_to, so it can offer the way back here.
    expect(exercises).toHaveAttribute("href", `https://exercises.cybericebox.local?return_to=${encodeURIComponent(window.location.href)}`)
    expect(exercises).not.toHaveAttribute("aria-current")
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.analytics" }))
    const analytics = ["Users:/analytics/users", "Events:/analytics/events", "Tasks:/analytics/catalog", "Infrastructure:/analytics/infrastructure", "Notifications:/analytics/notifications"]
    for (const entry of analytics) {
      const [name, href] = entry.split(":")
      expect(screen.getByRole("link", { name: `admin.nav.analytics${name}` })).toHaveAttribute("href", href)
    }
    expect(screen.queryByRole("link", { name: "admin.nav.settingsTasks" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "admin.nav.events" })).toHaveAttribute("aria-current", "page")
  })

  it("opens the group of the current page at mount and follows navigation, keeping a group the reader opened", () => {
    nav.path = "/logs/audit/"
    const { rerender } = render(<Sidebar />)
    expect(screen.getByRole("button", { name: "admin.nav.section.logs" })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("button", { name: "admin.nav.analytics" })).toHaveAttribute("aria-expanded", "false")

    nav.path = "/analytics/users/"
    rerender(<Sidebar />)
    expect(screen.getByRole("button", { name: "admin.nav.analytics" })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("link", { name: "admin.nav.analyticsUsers" })).toHaveAttribute("aria-current", "page")
    // The group the reader opened by hand stays; a page outside any group does not close it.
    fireEvent.click(screen.getByRole("button", { name: "ui.notif.menu" }))
    nav.path = "/events/"
    rerender(<Sidebar />)
    expect(screen.getByRole("button", { name: "ui.notif.menu" })).toHaveAttribute("aria-expanded", "true")
  })

  it("has no collapse control", () => {
    render(<Sidebar />)
    expect(screen.queryByRole("button", { name: "admin.shell.collapsePanel" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.shell.expandPanel" })).not.toBeInTheDocument()
  })

  it("uses the event sidebar structure: one row style, an icon on every row and sub-item, no section headings", () => {
    const { container } = render(<Sidebar />)
    expect(screen.queryByText("admin.nav.section.content")).not.toBeInTheDocument()
    const nav = container.querySelector("nav")!
    const rows = Array.from(nav.querySelectorAll<HTMLElement>(":scope > a, :scope > section > button"))
    // Overview, Events, Catalog + the groups People and access / Analytics / Notifications / Platform.
    expect(rows.map((row) => row.textContent)).toEqual(["admin.nav.dashboard", "admin.nav.events", "admin.nav.exercisesui.link.newTab", "admin.nav.usersAndAccess", "admin.nav.section.labs", "admin.nav.analytics", "ui.notif.menu", "admin.nav.section.logs"])
    for (const row of rows) {
      expect(row).toHaveClass("ib-admin-side__item")
      expect(row.querySelector("svg")).toBeTruthy()
    }
    for (const heading of nav.querySelectorAll("button[aria-expanded]")) fireEvent.click(heading)
    const subItems = nav.querySelectorAll("section a")
    expect(subItems.length).toBeGreaterThan(10)
    for (const link of subItems) expect(link.querySelector("svg"), link.textContent ?? "").toBeTruthy()
  })

  it("indents nothing: sub-items sit in the same column as the group header", () => {
    const { container } = render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.analytics" }))
    const items = container.querySelector("#admin-group-analytics")!
    expect(items.className).toBe("ib-admin-side__items")
    expect(items.className).not.toMatch(/\b(ml-|pl-|border-l)/)
    expect(items.querySelector("a")!.className).toBe("ib-admin-side__item")
  })

  it("groups collapse and expand, and the group of the current page starts open", () => {
    nav.path = "/notifications/journal"
    render(<Sidebar />)
    const group = screen.getByRole("button", { name: "ui.notif.menu" })
    expect(group).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(group)
    expect(group).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("link", { name: "ui.notif.menu.journal" })).not.toBeInTheDocument()
  })

  it("Platform is a normal collapsible group", () => {
    rights.denied = new Set()
    const original = rights.infrastructure
    rights.infrastructure = true
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.labs" }))
    expect(screen.getByRole("link", { name: "admin.nav.labs" })).toHaveAttribute("href", "/laboratory/stands")
    rights.infrastructure = original
  })

  describe("return to the event", () => {
    const from = (url: string, name = "CTF 2027") => window.history.replaceState(null, "", `/dashboard?from=${encodeURIComponent(url)}&from_name=${encodeURIComponent(name)}`)
    beforeEach(() => { document.cookie = "cib_consent=analytics:denied,functional:granted; path=/"; window.sessionStorage.clear(); window.history.replaceState(null, "", "/dashboard") })

    it("is hidden without an origin", () => {
      render(<Sidebar />)
      expect(screen.queryByRole("link", { name: /ui.sideMenu.back.event/ })).not.toBeInTheDocument()
    })

    it("names the event and links back when the origin is our event's /manage", async () => {
      from("https://ctf.example.org/manage/stands")
      render(<Sidebar />)
      const back = await screen.findByRole("link", { name: /ui.sideMenu.back.event/ })
      expect(back).toHaveAttribute("href", "https://ctf.example.org/manage/stands")
      // The origin outlives the address: it is kept for the session.
      window.history.replaceState(null, "", "/events")
      cleanup()
      render(<Sidebar />)
      expect(await screen.findByRole("link", { name: /ui.sideMenu.back.event/ })).toHaveAttribute("href", "https://ctf.example.org/manage/stands")
    })

    it("ignores a foreign host, another app of ours and a non-/manage page", () => {
      for (const url of ["https://evil.com/manage", "https://ctf.example.org.evil.com/manage", "https://exercises.example.org/manage", "https://id.example.org/manage", "https://ctf.example.org/participation", "http://ctf.example.org/manage"]) {
        cleanup()
        window.sessionStorage.clear()
        from(url)
        render(<Sidebar />)
        expect(screen.queryByRole("link", { name: /ui.sideMenu.back.event/ }), url).not.toBeInTheDocument()
      }
    })
  })
  it("orders the menu: home, events, catalogue, people, laboratories, Cyber Brain, analytics, notifications, system", () => {
    rights.settings = true
    accessRights.held = new Set([BRAIN_RIGHT])
    const { container } = render(<Sidebar />)
    const top = Array.from(container.querySelectorAll("nav > a, nav > section > button"), (row) => row.textContent?.replace("ui.link.newTab", ""))
    expect(top).toEqual(["admin.nav.dashboard", "admin.nav.events", "admin.nav.exercises", "admin.nav.usersAndAccess", "admin.nav.section.labs", "admin.nav.brain", "admin.nav.analytics", "ui.notif.menu", "admin.nav.section.settings", "admin.nav.section.logs"])
    for (const name of ["admin.nav.section.labs", "admin.nav.section.settings", "admin.nav.section.logs"]) {
      fireEvent.click(screen.getByRole("button", { name }))
      const id = name.split(".").pop()
      expect(Array.from(container.querySelector(`#admin-group-${id}`)!.children, (el) => el.textContent)).toEqual({
        labs: ["admin.nav.clusters", "admin.nav.labs", "admin.nav.resources", "admin.nav.elevations"],
        settings: ["admin.nav.settingsMail", "admin.nav.settingsTasks", "admin.nav.settingsRetention"],
        logs: ["admin.nav.errors", "admin.nav.audit"],
      }[id!])
    }
  })

  it("opens the task catalogue in a new tab and says so", () => {
    render(<Sidebar />)
    const catalogue = screen.getByRole("link", { name: /admin\.nav\.exercises.*ui\.link\.newTab/ })
    expect(catalogue).toHaveAttribute("target", "_blank")
    expect(catalogue).toHaveAttribute("rel", "noopener noreferrer")
  })
  it("shows the audit log only with platform.audit.read", () => {
    rights.denied = new Set(["platform.audit.read"])
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.logs" }))
    expect(screen.queryByRole("link", { name: "admin.nav.audit" })).not.toBeInTheDocument()
  })
  it("shows the system errors only with platform.errors.read", () => {
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.logs" }))
    expect(screen.getByRole("link", { name: "admin.nav.errors" })).toHaveAttribute("href", "/logs/errors")
    cleanup()
    rights.denied = new Set(["platform.errors.read"])
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "admin.nav.section.logs" }))
    expect(screen.queryByRole("link", { name: "admin.nav.errors" })).not.toBeInTheDocument()
  })
  it("does not show the platform infrastructure section without its permission", () => {
    rights.infrastructure = false
    rights.denied = new Set(["platform.audit.read", "platform.errors.read", "exercises.elevations.read", "infrastructure.write"])
    render(<Sidebar />)
    expect(screen.queryByRole("link", { name: "admin.nav.labs" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.nav.elevations" })).not.toBeInTheDocument()
    expect(screen.queryByText("admin.nav.section.labs")).not.toBeInTheDocument()
  })

  it("shows resource requests with the review permission", () => {
    nav.path = "/laboratory/requests"
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.elevations" })).toHaveAttribute("href", "/laboratory/requests")
  })

  it("hides the whole analytics group without analytics.read, even with users.read (the pages need analytics.read)", () => {
    rights.denied = new Set(["analytics.read", "notifications.templates.read"])
    nav.path = "/users"
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.users" })).toHaveAttribute("href", "/users")
    expect(screen.queryByRole("button", { name: "admin.nav.analytics" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "admin.nav.analyticsUsers" })).not.toBeInTheDocument()
  })

  it("keeps the access pages in the users group, each only with its right", () => {
    nav.path = "/users"
    render(<Sidebar />)
    // A server without the access model: the list of users alone.
    expect(screen.getByRole("link", { name: "admin.nav.users" })).toHaveAttribute("aria-current", "page")
    for (const name of ["admin.nav.groups", "admin.nav.roles"]) expect(screen.queryByRole("link", { name })).not.toBeInTheDocument()
    cleanup()
    accessRights.held = new Set(["groups.manage", "roles.view", "audit.view"])
    nav.path = "/access/role/"
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.groups" })).toHaveAttribute("href", "/access/groups")
    expect(screen.getByRole("link", { name: "admin.nav.roles" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "admin.nav.groups" })).not.toHaveAttribute("aria-current")
  })

  it("opens the group of an access page even though the rights arrive after the menu", () => {
    nav.path = "/access/groups/"
    const { rerender } = render(<Sidebar />)
    accessRights.held = new Set(["groups.manage"])
    rerender(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.groups" })).toHaveAttribute("aria-current", "page")
  })

  it("marks the current page of the analytics group alone", () => {
    nav.path = "/analytics/events"
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "admin.nav.analyticsUsers" })).not.toHaveAttribute("aria-current")
    expect(screen.queryByRole("link", { name: "admin.nav.analyticsOverview" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "admin.nav.analyticsEvents" })).toHaveAttribute("aria-current", "page")
  })

  it("has the notifications group of the shared list, the same as the event panel", () => {
    nav.path = "/notifications/journal"
    const { container } = render(<Sidebar />)
    const group = container.querySelector("#admin-group-notifications")!
    const order = Array.from(group.children).map((n) => (n.tagName === "HR" ? "|" : n.textContent))
    expect(order.filter((row) => row !== "|")).toEqual(NOTIFICATION_PAGES.map((page) => page.label))
    expect(order.indexOf("|")).toBe(2) // the line stands before «Шаблони», as in the event panel
    expect(Array.from(group.querySelectorAll("a"), (a) => a.getAttribute("href"))).toEqual(["/notifications/broadcasts", "/notifications/banners", "/notifications/templates/email", "/notifications/journal", "/notifications/settings"])
    expect(NOTIFICATION_PAGES.map((page) => page.path)).toEqual(["broadcasts", "banners", "templates", "journal", "settings"])
  })

  it("shows how many elevation requests wait for a decision beside the menu item", () => {
    pendingElevations.count = 3
    render(<Sidebar />)
    expect(screen.getByLabelText("admin.nav.elevations.pending")).toHaveTextContent("3")
    pendingElevations.count = 0
  })
})
