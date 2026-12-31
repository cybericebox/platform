import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { Sidebar } from "./Sidebar"
import { MobileDrawer } from "./MobileDrawer"
import { useRef, useState } from "react"


const state = vi.hoisted(() => ({ path: "/", admin: true, segment: null as string | null }))
vi.mock("next/navigation", () => ({ usePathname: () => state.path, useSelectedLayoutSegment: () => state.segment }))
vi.mock("./AccessContext", () => ({ useExerciseAccess: () => ({ access: { IsAdmin: state.admin } }) }))
vi.mock("@/lib/useBackLink", () => ({ useBackLink: () => null }))
const labs = vi.hoisted(() => ({ may: false, count: 0, open: vi.fn() }))
vi.mock("./MyLabs", () => ({ useMyLabs: () => ({ ...labs, items: [] }) }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

function Drawer() {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return <><header><button ref={trigger} onClick={() => setOpen(true)}>open</button></header><MobileDrawer open={open} onOpenChange={setOpen} anchor={trigger} onReturnFocus={() => trigger.current?.focus()} /></>
}

describe("catalog sidebar", () => {
  beforeEach(() => { state.path = "/"; state.admin = true; state.segment = null; labs.may = false; labs.count = 0 })

  it("has «My stands» after the catalog for who may test, with the count, and opens the list without leaving the page", () => {
    labs.may = true
    labs.count = 2
    const onNavigate = vi.fn()
    render(<Sidebar onNavigate={onNavigate} />)
    const item = screen.getByRole("button", { name: /exercises\.nav\.stands/ })
    expect(item).toHaveTextContent("2")
    expect(screen.getByRole("navigation").children[1].contains(item) || screen.getByRole("navigation").children[1] === item).toBe(true)
    fireEvent.click(item)
    expect(labs.open).toHaveBeenCalledOnce()
    expect(onNavigate).toHaveBeenCalledOnce()
  })

  it("links catalog, guide and proposals with the active section and navigation callback", () => {
    const onNavigate = vi.fn()
    render(<Sidebar onNavigate={onNavigate} />)
    expect(Array.from(screen.getByRole("navigation").querySelectorAll("a")).map((link) => link.getAttribute("href")?.replace(/(.)\/$/, "$1"))).toEqual(["/", "/guide", "/proposals"])
    expect(screen.getByRole("link", { name: "exercises.nav.catalog" })).toHaveAttribute("aria-current", "page")
    expect(screen.queryByRole("button")).toBeNull()
    fireEvent.click(screen.getByRole("link", { name: "exercises.nav.catalog" }))
    expect(onNavigate).toHaveBeenCalledOnce()
  })

  it("marks the guide item active on /guide pages and the catalog item inactive", () => {
    state.path = "/guide/answers/"
    render(<Sidebar />)
    expect(screen.getByRole("link", { name: "exercises.nav.guide" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "exercises.nav.catalog" })).not.toHaveAttribute("aria-current")
  })

  it("marks nothing on the 404 page, whatever its address starts with", () => {
    state.segment = "/_not-found"
    for (const path of ["/nope/", "/guide/nope/", "/proposals/nope/"]) {
      state.path = path
      const { unmount } = render(<Sidebar />)
      expect(screen.getByRole("navigation").querySelector("[aria-current]")).toBeNull()
      unmount()
    }
  })

  it("hides admin-only proposals and has no bookings of its own", () => {
    state.admin = false
    render(<Sidebar />)
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByRole("link", { name: "exercises.nav.proposals" })).not.toBeInTheDocument()
  })

  it("closes the phone drawer with Escape and restores focus to its trigger", async () => {
    render(<Drawer />)
    const trigger = screen.getByRole("button", { name: "open" })
    fireEvent.click(trigger)
    const dialog = screen.getByRole("dialog", { name: "exercises.nav.label" })
    expect(screen.getAllByRole("navigation")).toHaveLength(1)
    fireEvent.keyDown(dialog, { key: "Escape" })
    await vi.waitFor(() => expect(trigger).toHaveFocus())
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("closes the phone drawer when a section is chosen", async () => {
    render(<Drawer />)
    fireEvent.click(screen.getByRole("button", { name: "open" }))
    fireEvent.click(screen.getByRole("link", { name: "exercises.nav.catalog" }))
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })
  it("opens the phone menu as an overlay under the header: the panel and its backdrop start at the header's bottom edge", () => {
    render(<Drawer />)
    const trigger = screen.getByRole("button", { name: "open" })
    vi.spyOn(trigger.closest("header")!, "getBoundingClientRect").mockReturnValue({ bottom: 96 } as DOMRect)
    fireEvent.click(trigger)
    const panel = screen.getByRole("dialog", { name: "exercises.nav.label" })
    expect(panel.style.top).toBe("96px")
    expect(document.querySelector("[data-drawer-backdrop]")).toHaveStyle({ top: "96px" })
  })

})
