// App navigation belongs to the sidebar, not the account menu.
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { TopBar } from "./TopBar"

const route = vi.hoisted(() => ({ segment: null as string | null }))
vi.mock("next/navigation", () => ({ usePathname: () => "/proposals", useSelectedLayoutSegment: () => route.segment, useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ me: { FirstName: "Ada", LastName: "L", Email: "a@example.org" }, can: () => true }) }))
vi.mock("./AccessContext", () => ({ useExerciseAccess: () => ({ access: { IsAdmin: true } }) }))
vi.mock("@/components/user-menus/InboxButton", () => ({ InboxButton: () => null }))
vi.mock("./RunningTestsMenu", () => ({ RunningTestsMenu: () => null }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

describe("TopBar sections", () => {
  it("carries the name of the site on the 404 page, not a section", () => {
    route.segment = "/_not-found"
    render(<TopBar />)
    expect(screen.getByRole("banner")).toHaveTextContent("app.brand")
    expect(screen.queryByText("exercises.nav.proposals")).not.toBeInTheDocument()
    route.segment = null
  })

  it("keeps application navigation out of the account menu and the top bar", () => {
    render(<TopBar />)
    fireEvent.pointerDown(screen.getByRole("button", { name: "accountMenu.label" }), { button: 0, ctrlKey: false })
    expect(screen.queryByRole("menuitem", { name: "exercises.nav.proposals" })).not.toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "exercises.nav.catalog" })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "exercises.nav.proposals" })).not.toBeInTheDocument()
    expect(screen.getAllByRole("menuitem")[0]).toHaveTextContent("accountMenu.profile")
  })
})
