import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { StandNetworkFacts } from "./StandNetworkFacts"

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/api/infrastructure", () => ({ getCurrentLabs: api.get }))

describe("VPN and access facts of a stand", () => {
  it("asks nothing until opened, then shows only this stand's clients and rules", async () => {
    const payload = { clients: [{ name: "alice", status: { assignedIp: "10.0.0.2", statistics: { rxBytes: 1024, txBytes: 2048 } } }], policies: [{ status: { rules: [{ clientName: "alice", labName: "web", action: "allow", packets: 5, bytes: 100 }] } }] }
    api.get.mockResolvedValue([{ EventID: "e", EventTeamID: "t", AgentID: "a", LabGroupName: "g", ObservedAt: "2026-12-30T10:00:00Z", Payload: payload }, { EventID: "e", EventTeamID: "other", AgentID: "a", LabGroupName: "o", ObservedAt: "2026-12-30T10:00:00Z", Payload: { clients: [{ name: "stranger" }] } }])
    const view = render(<StandNetworkFacts eventId="e" teamId="t" />)
    expect(api.get).not.toHaveBeenCalled()
    const details = view.container.querySelector("details")!
    details.open = true
    fireEvent(details, new Event("toggle"))
    expect(await screen.findByText(/10\.0\.0\.2/)).toBeInTheDocument()
    expect(screen.getByText(/alice → web: allow/)).toBeInTheDocument()
    expect(screen.queryByText("stranger")).not.toBeInTheDocument()
  })
})
