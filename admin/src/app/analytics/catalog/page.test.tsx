import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { CatalogSummary, TaskUsageRow, TasksAnalytics } from "@/api/platformAnalyticsCatalog"
import Page from "./page"

const mocks = vi.hoisted(() => ({ apiGet: vi.fn() }))
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), apiGet: mocks.apiGet }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => true, permissions: ["*"], role: "super_admin", me: null, isLoading: false }) }))
vi.mock("echarts-for-react", () => ({ default: ({ option }: { option: { series: unknown[] } }) => <div data-testid="echart">{option.series.length} series</div> }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("period=30d"),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/analytics/catalog",
}))

const period = { From: "2026-09-01T00:00:00Z", To: "2026-10-01T00:00:00Z", All: false }
const row = (over: Partial<TaskUsageRow>): TaskUsageRow => ({
  ExerciseID: "x1", TaskID: "t1", Exercise: "Web basics", Task: "Login bypass", Level: "easy", Categories: ["web"], EventsUsed: 3, Attempts: 40,
  TeamsTried: 10, TeamsEngaged: 12, Solves: 9, TeamsHinted: 3, SolveRate: 0.9, HintRate: 0.25, MedianSolveSeconds: 1500, Calibration: "ok", ...over,
})
const dead = row({ ExerciseID: "x2", TaskID: "t2", Exercise: "Crypto", Task: "Broken RSA", Level: "hard", Categories: ["crypto"], EventsUsed: 1, Attempts: 5,
  TeamsTried: 5, TeamsEngaged: 5, Solves: 0, TeamsHinted: 0, SolveRate: 0, HintRate: 0, MedianSolveSeconds: null, Calibration: "too_hard" })
const report: TasksAnalytics = {
  Period: period,
  Totals: { TasksUsed: 2, Uses: 4, Attempts: 45, Solves: 9, NeverSolved: 1, SolveRate: 0.6 },
  Categories: ["crypto", "web"], Levels: ["elementary", "easy", "medium", "hard", "expert"],
  Tasks: [row({}), dead], TasksTotal: 2, TasksLimit: 200,
  Unsolved: [dead], UnsolvedTotal: 1,
  ByCategory: [{ Category: "web", Tasks: 1, Uses: 3 }, { Category: "crypto", Tasks: 1, Uses: 1 }],
  ByLevel: [{ Level: "easy", Tasks: 1, TeamsTried: 10, Solves: 9, SolveRate: 0.9 }, { Level: "hard", Tasks: 1, TeamsTried: 5, Solves: 0, SolveRate: 0 }],
}
const empty: TasksAnalytics = {
  ...report, Totals: { TasksUsed: 0, Uses: 0, Attempts: 0, Solves: 0, NeverSolved: 0, SolveRate: 0 },
  Tasks: [], TasksTotal: 0, Unsolved: [], UnsolvedTotal: 0, ByCategory: [], ByLevel: [],
}

/** The report and the paged usage table answer on their own paths. */
const summary: CatalogSummary = {
  Period: period,
  Modules: { Total: 30, Published: 21, Draft: 6, Archived: 3, NeverUsed: 8 },
  Authors: { Active: 5, Publishing: 4, VersionsPublished: 12, ModulesFirstPublished: 2 },
  Proposals: { Waiting: 3, OldestWaitingSince: "2026-09-28T00:00:00Z", MedianWaitingSeconds: 7200, Offered: 9, Accepted: 5, Returned: 1, Declined: 2, Withdrawn: 0, MedianDecisionSeconds: null },
}

function serve(overview: TasksAnalytics) {
  mocks.apiGet.mockImplementation((path: string) => String(path).startsWith("/api/analytics/catalog") ? Promise.resolve(summary)
    : String(path).startsWith("/api/analytics/tasks/table")
    ? Promise.resolve({ Items: overview.Tasks, Total: overview.TasksTotal, Page: 1, PageSize: 25 })
    : String(path).startsWith("/api/analytics/tasks/unsolved")
      ? Promise.resolve({ Items: overview.Unsolved, Total: overview.UnsolvedTotal, Page: 1, PageSize: 25 })
      : Promise.resolve(overview))
}
const tableCalls = () => mocks.apiGet.mock.calls.map((c) => String(c[0])).filter((path) => path.startsWith("/api/analytics/tasks/table"))

beforeEach(() => mocks.apiGet.mockReset())

/** «Фільтр» → the field → one of its values. */
async function addFilter(field: string, value: string) {
  fireEvent.click(screen.getAllByRole("button", { name: "Фільтр" })[0])
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: new RegExp(`^${field}`) }))
  fireEvent.click(await screen.findByRole("checkbox", { name: new RegExp(`^${value}`) }))
}

describe("platform analytics: task catalog", () => {
  it("shows the crest while loading", async () => {
    let finish: (value: unknown) => void = () => {}
    mocks.apiGet.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    render(<Page />)
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0)
    serve(report)
    finish(report)
    await screen.findByRole("table", { name: "Використання й калібрування" })
  })

  it("shows usage, calibration and the never solved tasks", async () => {
    serve(report)
    render(<Page />)
    const usage = await screen.findByRole("table", { name: "Використання й калібрування" })
    expect(within(usage).getByText("Login bypass")).toBeInTheDocument()
    expect(within(usage).getByText("90%")).toBeInTheDocument()
    expect(within(usage).getByText("25 хв")).toBeInTheDocument()
    // Hints are chosen in «Колонки»: the default set fits the frame.
    expect(within(usage).queryByRole("columnheader", { name: "Підказки" })).not.toBeInTheDocument()
    expect(within(usage).getByText("Надто складне")).toBeInTheDocument()
    const unsolved = screen.getByRole("table", { name: "Ніколи не розвʼязані завдання" })
    expect(within(unsolved).getByText("Broken RSA")).toBeInTheDocument()
    expect(within(unsolved).queryByText("Login bypass")).toBeNull()
    expect((await screen.findAllByTestId("echart")).length).toBe(2)
    expect(screen.getAllByRole("button", { name: "Дії сторінки" })).toHaveLength(2)
  })

  it("shows the state of the catalogue, its authors and offers", async () => {
    serve(report)
    render(<Page />)
    const now = await screen.findByRole("region", { name: "Завдання зараз" })
    expect(await within(now).findByText("21")).toBeInTheDocument()
    expect(within(now).getByText("Жодного разу не взяті")).toBeInTheDocument()
    const offers = screen.getByRole("region", { name: "Пропозиції всім заходам" })
    expect(within(offers).getByText("Найдовше чекає")).toBeInTheDocument()
    expect(mocks.apiGet.mock.calls.map((c) => String(c[0]))).toContainEqual(expect.stringMatching(/^\/api\/analytics\/catalog\?from=.+&to=.+$/))
  })

  it("filters by category and level through the request, the options come from the response", async () => {
    serve(report)
    render(<Page />)
    await screen.findByRole("table", { name: "Використання й калібрування" })
    await addFilter("Теги", "web")
    await waitFor(() => expect(tableCalls().at(-1)).toMatch(/category=web/))
    fireEvent.keyDown(document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    await addFilter("Рівень", "Складне")
    await waitFor(() => expect(tableCalls().at(-1)).toMatch(/category=web&level=hard/))
  })

  it("pages, searches and sorts the usage table on the server", async () => {
    serve(report)
    render(<Page />)
    const usage = await screen.findByRole("table", { name: "Використання й калібрування" })
    expect(screen.getAllByText("Усього: 2")[0]).toBeInTheDocument()
    expect(tableCalls()[0]).toMatch(/page=1.*pageSize=25.*sortBy=eventsUsed.*sortDir=desc/)
    fireEvent.click(within(usage).getByRole("button", { name: /Спроби/ }))
    await waitFor(() => expect(tableCalls().some((path) => path.includes("sortBy=attempts"))).toBe(true))
    fireEvent.change(screen.getAllByRole("searchbox", { name: "Пошук за завданням" })[0], { target: { value: "sql" } })
    await waitFor(() => expect(tableCalls().some((path) => path.includes("search=sql") && path.includes("page=1"))).toBe(true))
  })

  it("shows empty states when no task was used", async () => {
    serve(empty)
    const { container } = render(<Page />)
    await screen.findByText("Немає використаних завдань за цей період")
    expect(screen.getByText("Усі використані завдання хтось розвʼязав")).toBeInTheDocument()
    expect(container.querySelectorAll("[data-empty-state]").length).toBeGreaterThanOrEqual(4)
  })

  it("shows the load error with a retry", async () => {
    mocks.apiGet.mockRejectedValue(new Error("boom"))
    render(<Page />)
    const retry = await screen.findAllByRole("button", { name: "Спробувати ще раз" })
    serve(report)
    fireEvent.click(retry[0])
    await screen.findByRole("table", { name: "Використання й калібрування" })
  })
})
