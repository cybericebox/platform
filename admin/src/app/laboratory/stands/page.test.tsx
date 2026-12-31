import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import Page from "./page"

const apiGet = vi.fn()
const apiPost = vi.fn()
let search = ""
let permissions = ["infrastructure.read", "infrastructure.write"]
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), apiGet: (...args: unknown[]) => apiGet(...args), apiPost: (...args: unknown[]) => apiPost(...args) }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (perm: string) => permissions.includes(perm) }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(search) }))

const agent = { ID: "agent-1", Key: "primary", Name: "Primary", Configured: true, Healthy: true }
const okStatus = { Available: true, Healthy: true, Mode: "available", Agents: [agent], Capabilities: { Laboratories: true } }

type Routes = { status?: unknown; stands?: unknown; events?: unknown; testLabs?: unknown }
function serve(routes: Routes = {}) {
  const pick = (value: unknown, fallback: unknown) => value instanceof Error ? Promise.reject(value) : Promise.resolve(value ?? fallback)
  apiGet.mockImplementation((path: string) => {
    if (path.endsWith("/status")) return pick(routes.status, okStatus)
    if (path.includes("/test-labs")) return pick(routes.testLabs, { Items: [], Total: 0, Page: 1, PageSize: 25 })
    if (path.includes("/stands/events")) return pick(routes.events, [{ ID: "event-1", Name: "Осінній CTF", Tag: "autumn" }])
    if (path.includes("/stands")) return pick(routes.stands, { Items: [], Total: 0, Page: 1, PageSize: 25 })
    return Promise.reject(new Error(path))
  })
}

beforeEach(() => {
  apiGet.mockReset()
  apiPost.mockReset()
  search = ""
  permissions = ["infrastructure.read", "infrastructure.write"]
  serve()
})
afterEach(() => { vi.useRealTimers() })

describe("infrastructure page", () => {
  it("has two tabs, the team stands and the test runs, and no tiles above them", async () => {
    render(<Page />)
    expect(await screen.findAllByRole("tab")).toHaveLength(2)
    // A laboratory that works says nothing about itself.
    expect(screen.queryByText(/не відповіда|Доступна/)).not.toBeInTheDocument()
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Робочі стенди", "Тестові стенди"])
    expect(apiGet).not.toHaveBeenCalledWith("/api/infrastructure/summary")
    expect(apiGet).not.toHaveBeenCalledWith("/api/infrastructure/monitoring/current")
  })

  it("shows only a not-connected state, without refresh or tables, when no agent is configured", async () => {
    serve({ status: { Available: false, Healthy: false, Mode: "missing_config", Agents: [], Capabilities: { Laboratories: false }, Warning: { Code: "infrastructure_unavailable", Message: "No infrastructure agent is configured" } } })
    render(<Page />)
    expect(await screen.findByText(/Лабораторії не підключено/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Оновити/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.queryByText("No infrastructure agent is configured")).not.toBeInTheDocument()
  })

  it("warns above the table which cluster does not answer, and leads to the clusters", async () => {
    serve({ status: { ...okStatus, Healthy: false, Mode: "unhealthy", Agents: [{ ...agent, Healthy: false }], Warning: { Code: "agent_unhealthy", Message: "x" } } })
    render(<Page />)
    expect(await screen.findByText("Кластер «Primary» не відповідає, дані можуть бути застарілі.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Кластери" })).toHaveAttribute("href", "/laboratory/clusters")
  })

  describe("auto-refresh", () => {
    const listCalls = () => apiGet.mock.calls.filter((c) => String(c[0]).endsWith("/status")).length
    const setHidden = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
      document.dispatchEvent(new Event("visibilitychange"))
    }
    afterEach(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }) })

    it("polls every 20 seconds, pauses while the tab is hidden and resumes when visible", async () => {
      vi.useFakeTimers()
      render(<Page />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(listCalls()).toBe(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
      expect(listCalls()).toBe(2)
      setHidden(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(listCalls()).toBe(2)
      setHidden(false)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(listCalls()).toBe(3)
    })

    it("shows the live sign with the time of the last update, and no button to refresh", async () => {
      vi.useFakeTimers()
      render(<Page />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByRole("status", { name: /Оновлюється наживо/ })).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Дії сторінки" })).not.toBeInTheDocument()
    })
  })
})
