import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Page from "./page"

const h = vi.hoisted(() => ({ held: new Set<string>(), tab: "" }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (permission: string) => h.held.has(permission) }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.tab ? `tab=${h.tab}` : "") }))
vi.mock("@/components/agents/AgentsPage", () => ({ AgentsPage: ({ slices }: { slices?: React.ReactNode }) => <div>{slices}<p>cluster table</p></div> }))
vi.mock("@/components/settings/NodeProfilesCard", () => ({ NodeProfilesCard: () => <p>profiles card</p> }))

describe("clusters page", () => {
  beforeEach(() => { h.held = new Set(["infrastructure.read", "platform.settings.read"]); h.tab = "" })

  it("shows the clusters with a way to the node profiles, and the profiles by address", () => {
    const view = render(<Page />)
    expect(screen.getByText("cluster table")).toBeInTheDocument()
    expect(screen.queryByText("profiles card")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Профілі вузлів" })).toHaveAttribute("href", "/laboratory/clusters?tab=profiles")
    view.unmount()
    h.tab = "profiles"
    render(<Page />)
    expect(screen.getByText("profiles card")).toBeInTheDocument()
    expect(screen.queryByText("cluster table")).not.toBeInTheDocument()
  })

  it("draws no tab the person has no right to", () => {
    h.held = new Set(["infrastructure.read"])
    h.tab = "profiles"
    const view = render(<Page />)
    expect(screen.getByText("cluster table")).toBeInTheDocument()
    expect(screen.queryByText("profiles card")).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Профілі вузлів" })).not.toBeInTheDocument()
    view.unmount()
    h.held = new Set(["platform.settings.read"])
    h.tab = ""
    render(<Page />)
    expect(screen.getByText("profiles card")).toBeInTheDocument()
    expect(screen.queryByText("cluster table")).not.toBeInTheDocument()
  })
})
