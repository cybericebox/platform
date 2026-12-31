import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { Agent } from "@/api/agents"
import type { CapacityObservation } from "@/api/infrastructure"
import { CapacityCell } from "./CapacityCell"

const G = 1024 ** 3
const agent = { ID: "a1", Name: "Primary", Capacity: { CPUMillicores: 48000, MemoryBytes: 192 * G, SeenAt: "2026-09-24T12:00:00Z" } } as unknown as Agent
const observed = (payload: unknown) => ({ ID: "c1", AgentID: "a1", ObservedAt: "2026-09-24T12:00:00Z", Payload: payload }) as unknown as CapacityObservation

describe("cluster capacity cell", () => {
  it("says what is reserved of what the cluster gives, with a bar", () => {
    const view = render(<CapacityCell agent={agent} resource="cpu" observation={observed({ hasCpuQuota: true, cpuQuotaMillicores: "48000", cpuReservedMillicores: "12000" })} />)
    expect(view.container).toHaveTextContent("12 / 48")
    const bar = screen.getByRole("progressbar")
    expect(bar).toHaveAttribute("aria-valuenow", "12000")
    expect(bar).toHaveAttribute("aria-valuemax", "48000")
  })

  it("gives memory in GiB and keeps the real number when more is reserved than there is", () => {
    const view = render(<CapacityCell agent={agent} resource="memory" observation={observed({ hasMemoryQuota: true, memoryQuotaBytes: String(4 * G), memoryReservedBytes: String(5 * G) })} />)
    expect(view.container).toHaveTextContent("5 / 4 ГіБ")
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(4 * G))
  })

  it("shows the told capacity alone when nothing is measured, and a dash when nothing is known", () => {
    const view = render(<CapacityCell agent={agent} resource="cpu" observation={undefined} />)
    expect(view.container).toHaveTextContent("— / 48")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    view.rerender(<CapacityCell agent={{ ...agent, Capacity: { CPUMillicores: null, MemoryBytes: null, SeenAt: null } } as unknown as Agent} resource="cpu" observation={undefined} />)
    expect(view.container).toHaveTextContent(/^—$/)
  })
})
