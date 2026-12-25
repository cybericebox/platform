import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { AdminShell } from "./AdminShell"
import { useRole } from "@/lib/useRole"
import { ApiError } from "@/api/client"

vi.mock("@/lib/useRole", () => ({ useRole: vi.fn() }))
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }))
vi.mock("./SignInRedirect", () => ({ SignInRedirect: () => <div>redirecting-to-sign-in</div> }))
vi.mock("./Sidebar", () => ({ navGroupLabel: () => null, Sidebar: () => <aside>side menu</aside> }))
vi.mock("./TopBar", () => ({ TopBar: ({ brand }: { brand?: boolean }) => <header>{brand ? "bar with logo" : "top bar"}</header> }))
vi.mock("./SiteBanner", () => ({ SiteBannerBar: () => null }))
vi.mock("./MobileDrawer", () => ({ MobileDrawer: () => null }))

const base = { me: null, permissions: [], can: () => false, retry: vi.fn() }

describe("AdminShell session gate", () => {
  it("shows the 500 page with a retry when the session check fails", () => {
    const retry = vi.fn()
    vi.mocked(useRole).mockReturnValue({ ...base, role: null, isLoading: false, error: new Error("API 500"), retry })
    render(<AdminShell>x</AdminShell>)
    expect(document.querySelector('[data-state-picture="torn"]')).not.toBeNull()
    screen.getAllByRole("button")[0].click()
    expect(retry).toHaveBeenCalledOnce()
    expect(screen.queryByText("redirecting-to-sign-in")).not.toBeInTheDocument()
  })

  it("shows the reference number of a 5xx answer", () => {
    const err = new ApiError(500, null, "boom", undefined, undefined, undefined, "0a1b2c3d-0000-0000-0000-000000000000")
    vi.mocked(useRole).mockReturnValue({ ...base, role: null, isLoading: false, error: err })
    render(<AdminShell>x</AdminShell>)
    expect(screen.getByText(/0a1b2c3d/)).toBeInTheDocument()
  })

  it.each([
    ["wide", true, "side menu"],
    ["narrow", false, "top bar"],
  ])("a failed session check keeps the site frame on a %s screen: the navigation stands around the error", (_, wide, navigation) => {
    vi.mocked(useRole).mockReturnValue({ ...base, role: null, isLoading: false, error: new Error("API 500") })
    window.matchMedia = (() => ({ matches: wide, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    render(<AdminShell><p>page content</p></AdminShell>)
    expect(screen.getByText(navigation)).toBeInTheDocument()
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("heading", { level: 1 }))
    expect(screen.queryByText("page content")).not.toBeInTheDocument()
  })

  it.each([
    ["the session is still loading", { role: null, isLoading: true }],
    ["there is no session", { role: null, isLoading: false }],
    ["the account has no rights", { role: "user" as const, isLoading: false, me: { Email: "a@b.test" } as never }],
    ["the session is fine", { role: "admin" as const, isLoading: false }],
  ])("the global error text stays in the frame, with no redirect, when %s", (_, state) => {
    vi.mocked(useRole).mockReturnValue({ ...base, error: null, ...state })
    render(<AdminShell failure={<p>global failure</p>} />)
    expect(screen.getByRole("main")).toHaveTextContent("global failure")
    expect(screen.queryByText("redirecting-to-sign-in")).not.toBeInTheDocument()
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("redirects to sign-in on 401 (no error, no session)", () => {
    vi.mocked(useRole).mockReturnValue({ ...base, role: null, isLoading: false, error: null })
    render(<AdminShell>x</AdminShell>)
    expect(screen.getByText("redirecting-to-sign-in")).toBeInTheDocument()
  })
})
