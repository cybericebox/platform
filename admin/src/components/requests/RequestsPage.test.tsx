import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ResourceRequest } from "@/api/resourceRequests"
import { RequestsPage } from "./RequestsPage"

const apiGet = vi.fn()
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), apiGet: (...a: unknown[]) => apiGet(...a) }))
vi.mock("@/api/tablePrefs", () => ({ getTablePrefs: () => Promise.resolve(null), putTablePrefs: () => Promise.resolve({}), deleteTablePrefs: () => Promise.resolve() }))
let permissions: string[] = []
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (perm: string) => permissions.includes(perm) }) }))
vi.mock("@/lib/access", () => ({ useAccess: () => ({ status: "failed", mine: null }) }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

const item = (over: Partial<ResourceRequest> = {}): ResourceRequest => ({
  ID: "r1", Kind: "machines", Status: "pending", SubjectType: "module", SubjectID: "m1", SubjectName: "Forensics", RequestedByName: "Олена",
  RequestedAt: "2026-10-02T10:00:00Z", AskedCPUMillicores: 6000, AskedMemoryBytes: 12 * 1024 ** 3, From: null, To: null, DatesAsked: false, Fits: true, ...over,
})
const change = item({ ID: "c1", Kind: "reservation_change", SubjectType: "event", SubjectName: "Autumn CTF", RequestedByName: "Ігор", AskedCPUMillicores: null, AskedMemoryBytes: null, DatesAsked: true, Fits: false, RequestedAt: "2026-10-03T10:00:00Z" })
const serve = (items: ResourceRequest[]) => apiGet.mockResolvedValue({ Items: items, Total: items.length })
const names = () => screen.queryAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/laboratory/requests/detail")).map((link) => link.textContent)

describe("requests for resources", () => {
  beforeEach(() => { apiGet.mockReset(); window.localStorage.clear(); window.history.replaceState(null, "", "/laboratory/requests/"); permissions = ["infrastructure.write", "exercises.elevations.read"] })

  it("lists both kinds that wait for a decision, with what they ask and whether there is room", async () => {
    serve([item(), change, item({ ID: "r3", SubjectName: "Decided", Status: "approved", Fits: null })])
    render(<RequestsPage />)
    const link = await screen.findByRole("link", { name: "Autumn CTF" })
    expect(apiGet).toHaveBeenCalledWith("/api/resource-requests?page=1&pageSize=200")
    expect(link).toHaveAttribute("href", "/laboratory/requests/detail?id=c1&kind=reservation_change")
    const row = within(link.closest("tr")!)
    expect(row.getByText("Резерв заходу")).toBeInTheDocument()
    expect(row.getByText("Інші дати")).toBeInTheDocument()
    expect(row.getByText("Бракує")).toBeInTheDocument()
    const machines = within(screen.getByRole("link", { name: "Forensics" }).closest("tr")!)
    expect(machines.getByText("6 vCPU · 12 ГіБ")).toBeInTheDocument()
    expect(machines.getByText("Вистачає")).toBeInTheDocument()
    expect(names()).not.toContain("Decided")
  })

  it("narrows by kind and searches by name or person", async () => {
    serve([item(), change])
    render(<RequestsPage />)
    await screen.findByRole("link", { name: "Forensics" })
    fireEvent.click(screen.getByRole("radio", { name: "Резерв заходу" }))
    await waitFor(() => expect(names()).toEqual(["Autumn CTF"]))
    fireEvent.click(screen.getByRole("radio", { name: "Усі" }))
    fireEvent.change(screen.getByLabelText("Пошук за назвою або людиною"), { target: { value: "олена" } })
    await waitFor(() => expect(names()).toEqual(["Forensics"]))
  })

  it("has no switch of kinds for who decides only one of them", async () => {
    permissions = ["infrastructure.write"]
    serve([change])
    render(<RequestsPage />)
    await screen.findByRole("link", { name: "Autumn CTF" })
    expect(screen.queryByRole("radio", { name: "Усі" })).not.toBeInTheDocument()
  })

  it("shows the load error with a retry", async () => {
    apiGet.mockRejectedValue(new Error("down"))
    render(<RequestsPage />)
    const retry = await screen.findByRole("button", { name: /Спробувати ще раз/ })
    serve([])
    fireEvent.click(retry)
    expect(await screen.findByText("Запитів не знайдено")).toBeInTheDocument()
  })
})
