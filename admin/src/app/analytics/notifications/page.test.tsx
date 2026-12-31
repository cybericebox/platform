import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import Page from "./page"

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiGetBlob: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), apiGet: mocks.apiGet, apiGetBlob: mocks.apiGetBlob }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => true }) }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/analytics/notifications",
}))
vi.mock("echarts-for-react", () => ({ default: ({ option }: { option: { series: { name: string }[] } }) => <div data-testid="echart">{option.series.map((s) => s.name).join("|")}</div> }))

const report = {
  Period: { From: "2026-09-01T00:00:00Z", To: "2026-09-30T00:00:00Z", All: false },
  Channel: "", Transport: "", Type: "", IncludeTests: false,
  Sent: 18, Failed: 2, Total: 20, FailureRate: 0.1, Fallbacks: 1,
  Daily: [{ Day: "2026-09-28T00:00:00Z", Sent: 8, Failed: 2, Fallbacks: 0 }, { Day: "2026-09-29T00:00:00Z", Sent: 10, Failed: 0, Fallbacks: 1 }],
  ByTransport: [{ Key: "platform", Sent: 16, Failed: 2, Fallbacks: 0, Total: 18, FailureRate: 0.111 }, { Key: "unknown", Sent: 2, Failed: 0, Fallbacks: 1, Total: 2, FailureRate: 0 }],
  ByChannel: [{ Key: "email", Sent: 18, Failed: 2, Deferred: 4, Fallbacks: 1, Total: 20, FailureRate: 0.1 }, { Key: "in_app", Sent: 30, Failed: 0, Deferred: 0, Fallbacks: 0, Total: 30, FailureRate: 0 }],
  ByType: [{ Key: "user.account_created", Sent: 18, Failed: 2, Fallbacks: 1, Total: 20, FailureRate: 0.1 }],
  Errors: [{ Code: "550 5.1.1", Message: "smtp <address>: Recipient address rejected", Total: 2, LastAt: "2026-09-29T10:00:00Z" }],
  Options: { Transports: ["platform", "unknown"], Types: ["user.account_created"] },
}
const empty = { ...report, Sent: 0, Failed: 0, Total: 0, FailureRate: 0, Fallbacks: 0, Daily: [], ByTransport: [], ByChannel: [], ByType: [], Errors: [], Options: { Transports: [], Types: [] } }

beforeEach(() => { window.history.replaceState(null, "", "/test/"); mocks.apiGet.mockReset(); mocks.apiGetBlob.mockReset() })

// Every block keeps its export in its own «⋯».
async function exportFrom(menu: HTMLElement) {
  fireEvent.keyDown(menu, { key: "ArrowDown" })
  fireEvent.click(await screen.findByRole("menuitem", { name: "Експорт CSV" }))
}

/** «Фільтр» → the field → one of its values. */
async function addFilter(field: string, value: string) {
  fireEvent.click(screen.getAllByRole("button", { name: "Фільтр" })[0])
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: new RegExp(`^${field}`) }))
  fireEvent.click(await screen.findByRole("checkbox", { name: new RegExp(`^${value}`) }))
}

describe("notifications analytics page", () => {
  it("shows the crest inside every block while loading", () => {
    mocks.apiGet.mockReturnValue(new Promise(() => {}))
    render(<Page />)
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(6)
  })

  it("shows the empty state in the blocks", async () => {
    mocks.apiGet.mockResolvedValue(empty)
    const { container } = render(<Page />)
    expect(await screen.findByText("Помилок доставки за цей період немає")).toBeInTheDocument()
    expect(screen.getAllByText("Сповіщень за цей період не було").length).toBeGreaterThanOrEqual(4)
    expect(container.querySelectorAll("[data-empty-state]").length).toBeGreaterThanOrEqual(5)
  })

  it("shows LoadError with a retry that reloads", async () => {
    mocks.apiGet.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(report)
    render(<Page />)
    const retries = await screen.findAllByRole("button", { name: "Спробувати ще раз" })
    fireEvent.click(retries[0])
    expect(await screen.findByText("smtp <address>: Recipient address rejected")).toBeInTheDocument()
  })

  it("renders the report with translated transports and no switch of refreshing", async () => {
    mocks.apiGet.mockResolvedValue(report)
    render(<Page />)
    expect(await screen.findByText("smtp <address>: Recipient address rejected")).toBeInTheDocument()
    expect(mocks.apiGet.mock.calls[0][0]).toMatch(/^\/api\/analytics\/mail\?from=.+&to=.+$/)
    expect(screen.getAllByText("10%").length).toBeGreaterThanOrEqual(1)
    const transports = screen.getByRole("table", { name: "За транспортом" })
    expect(within(transports).getByText("Платформа")).toBeInTheDocument()
    expect(within(transports).getByText("Не вказано")).toBeInTheDocument()
    expect(screen.getByText("550 5.1.1")).toBeInTheDocument()
    expect(screen.queryByRole("switch", { name: /Автооновлення/ })).not.toBeInTheDocument()
    expect((await screen.findAllByTestId("echart"))[0]).toHaveTextContent("Надіслано|З помилкою")
  })

  it("shows the channel table with delivered, failed and deferred counts", async () => {
    mocks.apiGet.mockResolvedValue(report)
    render(<Page />)
    await screen.findByText("550 5.1.1")
    const channels = screen.getByRole("table", { name: "За каналом" })
    expect(within(channels).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(expect.arrayContaining(["Канал", "Надіслано", "З помилкою", "Відкладено"]))
    const email = within(within(channels).getByText("Пошта").closest("tr") as HTMLElement)
    expect(email.getByText("4")).toBeInTheDocument()
    expect(email.getByText("10%")).toBeInTheDocument()
    expect(within(within(channels).getByText("На сайті").closest("tr") as HTMLElement).getByText("30")).toBeInTheDocument()
  })

  it("filters the types table alone, and exports it with its filters", async () => {
    mocks.apiGet.mockResolvedValue(report)
    mocks.apiGetBlob.mockResolvedValue({ blob: new Blob(["x"]), filename: "x.csv" })
    URL.createObjectURL = vi.fn(() => "blob:x")
    URL.revokeObjectURL = vi.fn()
    render(<Page />)
    await screen.findByText("550 5.1.1")

    await addFilter("Канал", "На сайті")
    await waitFor(() => expect(mocks.apiGet.mock.calls.at(-1)?.[0]).toContain("channel=in_app"))
    fireEvent.keyDown(document.body, { key: "Escape" })
    fireEvent.click(screen.getByRole("switch", { name: /Враховувати тестові листи/ }))
    await waitFor(() => expect(mocks.apiGet.mock.calls.at(-1)?.[0]).toMatch(/channel=in_app.*includeTests=true|includeTests=true.*channel=in_app/))
    expect(screen.getByRole("table", { name: "За транспортом" })).toBeInTheDocument()

    await exportFrom(within(screen.getByRole("table", { name: "За типом сповіщення" }).closest("section") as HTMLElement).getByRole("button", { name: "Дії сторінки" }))
    await waitFor(() => expect(mocks.apiGetBlob).toHaveBeenCalled())
    const path = mocks.apiGetBlob.mock.calls[0][0] as string
    expect(path).toContain("table=by_type")
    expect(path).toContain("channel=in_app")
    expect(path).toContain("includeTests=true")
  })

  it("has no button to reload: the page updates itself", async () => {
    mocks.apiGet.mockResolvedValue(report)
    render(<Page />)
    await screen.findByText("550 5.1.1")
    expect(screen.queryByRole("button", { name: "Оновити" })).not.toBeInTheDocument()
  })
})
