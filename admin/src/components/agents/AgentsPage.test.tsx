import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ApiError } from "@/api/client"
import { AgentsPage } from "./AgentsPage"
import { agentState, featureChips, parsePriority } from "./agentView"
import type { Agent } from "@/api/agents"

const apiGet = vi.fn()
const apiPost = vi.fn()
const apiPut = vi.fn()
const apiDelete = vi.fn()
let permissions = ["infrastructure.read", "infrastructure.write"]
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiGet: (...a: unknown[]) => apiGet(...a), apiPost: (...a: unknown[]) => apiPost(...a), apiPut: (...a: unknown[]) => apiPut(...a), apiDelete: (...a: unknown[]) => apiDelete(...a),
}))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (perm: string) => permissions.includes(perm) }) }))

const agent = (over: Partial<Agent> = {}): Agent => ({
  ID: "a1", Name: "Київ", Source: "admin", Endpoint: "agent.test:443", Enabled: true, Priority: 10, HasCA: false, InUse: false, Tenant: "tenant-a", AccessKeyID: "k1", RetiredKeys: 0, Groups: 0,
  Capacity: { CPUMillicores: 4000, MemoryBytes: 8 * 1024 ** 3, SeenAt: "2026-10-01T10:00:00Z" },
  MeetsRequirements: true, Unmet: null,
  Features: { PersistenceAvailable: true, PersistenceDefaultDebounceMs: 0, PersistenceWriteQuotaBytes: 0, PersistenceMaxFileSizeBytes: 0, PersistenceExcludedPaths: null, ImageCacheEnabled: false, ImageCacheRegistries: null, SchedulerEnabled: true, SchedulerMaxPods: 5, LabsDomain: "", VPNEndpoint: "", ProxyGrantMaxTTLSeconds: 0 },
  FeaturesAt: "2026-10-01T10:00:00Z", ArchivedAt: null, CertExpiresAt: "2099-01-01T00:00:00Z", Connected: true, Healthy: true, LatencyMs: 12, Error: "", CreatedAt: "2026-09-01T00:00:00Z", UpdatedAt: "2026-09-01T00:00:00Z", ...over,
})

function serve(items: Agent[] | Error) {
  apiGet.mockImplementation((path: string) => {
    // A saved view from before the last columns: what the table keeps off by default stays off.
    if (path.includes("table-prefs")) return Promise.resolve({ ColumnOrder: ["name", "state", "enabled", "cpu", "memory", "groups", "priority", "source", "features"], Hidden: ["cert"] })
    if (path.includes("/delete-preview")) return Promise.resolve({ RunningGroups: 0, FutureReservations: [] })
    return items instanceof Error ? Promise.reject(items) : Promise.resolve({ Items: items })
  })
}

beforeEach(() => {
  for (const m of [apiGet, apiPost, apiPut, apiDelete]) m.mockReset()
  permissions = ["infrastructure.read", "infrastructure.write"]
  // The filters live in the address and the view of the table in the browser: every test starts without them.
  window.history.replaceState(null, "", "/")
  window.localStorage.clear()
})
afterEach(() => { vi.useRealTimers() })

describe("agent view helpers", () => {
  it("derives the state, features and priority", () => {
    expect(agentState(agent())).toBe("online")
    expect(agentState(agent({ Healthy: false }))).toBe("unreachable")
    expect(agentState(agent({ Connected: false }))).toBe("offline")
    expect(agentState(agent({ ArchivedAt: "2026-10-01T00:00:00Z" }))).toBe("archived")
    expect(featureChips(agent({ Features: null }))).toBeNull()
    expect(featureChips(agent())).toHaveLength(3)
    expect(parsePriority("0")).toBe(0)
    expect(parsePriority("10001")).toBeNull()
    expect(parsePriority("")).toBeNull()
  })
})

// A table row, found by the agent's name in its first column.
const row = async (name: string) => (await screen.findByText(name, { selector: ".ib-table__name" })).closest("tr")!

async function filterByState(state: string) {
  fireEvent.click(screen.getByRole("button", { name: "Фільтр" }))
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Стан/ }))
  fireEvent.click(await screen.findByRole("checkbox", { name: new RegExp(`^${state}`) }))
}

describe("agents page", () => {
  it("opens the form by the address only for someone who may add an agent", async () => {
    window.history.replaceState(null, "", "/laboratory/clusters?add=1")
    serve([agent()])
    permissions = ["infrastructure.read"]
    const { unmount } = render(<AgentsPage />)
    await row("Київ")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    unmount()
    permissions = ["infrastructure.read", "infrastructure.write"]
    render(<AgentsPage />)
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })

  it("lists agents with status, source, tenant, capacity and features", async () => {
    serve([agent(), agent({ ID: "a2", Name: "Львів", Source: "env", Priority: 20, Features: null, Connected: false })])
    render(<AgentsPage />)
    const first = await row("Київ")
    expect(within(first).getByText("На звʼязку")).toBeInTheDocument()
    expect(within(first).getByText("Додано вручну")).toBeInTheDocument()
    expect(within(first).getByText(/tenant-a/)).toBeInTheDocument()
    expect(within(first).getByText(/Збереження стану: так/)).toBeInTheDocument()
    const second = await row("Львів")
    expect(within(second).getByText("З конфігурації")).toBeInTheDocument()
    expect(within(second).getByText("Не підключено")).toBeInTheDocument()
    expect(within(second).getByText("Кластер ще не повідомив свої можливості")).toBeInTheDocument()
    expect(apiGet).toHaveBeenCalledWith("/api/infrastructure/agents")
  })

  it("offers the largest device of a cluster as a column that is off until chosen", async () => {
    apiGet.mockImplementation((path: string) => Promise.resolve(path.endsWith("/calendar/capacity")
      ? { Agents: [{ ID: "a1", DeviceMax: { CPUMillicores: 2000, MemoryBytes: 4 * 1024 ** 3 } }] }
      : { Items: [agent()] }))
    render(<AgentsPage />)
    await row("Київ")
    expect(screen.queryByText("2 vCPU · 4 ГіБ")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Колонки" }))
    fireEvent.click(await screen.findByRole("checkbox", { name: "Максимум пристрою" }))
    expect(await screen.findByText("2 vCPU · 4 ГіБ")).toBeInTheDocument()
  })

  it("flags an agent below the platform requirements", async () => {
    serve([agent(), agent({ ID: "a2", Name: "Львів", MeetsRequirements: false, Unmet: [{ Resource: "deviceCpu", Required: 250, Max: 100 }, { Resource: "devices", Required: 32, Max: 16 }] })])
    render(<AgentsPage />)
    // The reasons are behind the «problem» mark of the state column, read out as its name.
    const why = within(await row("Львів")).getByTestId("agent-problem")
    expect(why).toHaveTextContent("Є проблема")
    expect(why).toHaveAccessibleName(/Кластер не використовується/)
    expect(why).toHaveAccessibleName(/CPU на пристрій: потрібно 0,25 vCPU, є 0,1 vCPU/)
    expect(why).toHaveAccessibleName(/Пристроїв на лабораторію: потрібно 32, є 16/)
    expect(within(await row("Київ")).queryByTestId("agent-problem")).toBeNull()
  })

  it("shows the centered empty state and the load error with a retry", async () => {
    serve([])
    const { unmount } = render(<AgentsPage />)
    expect(await screen.findByText(/Кластерів ще немає/)).toBeInTheDocument()
    unmount()
    serve(new ApiError(500, null))
    render(<AgentsPage />)
    expect(await screen.findByText("Не вдалося завантажити кластери")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Спробувати ще раз" })).toBeInTheDocument()
  })

  it("loads archived agents when the state filter asks for them", async () => {
    serve([agent()])
    render(<AgentsPage />)
    await row("Київ")
    expect(apiGet).not.toHaveBeenCalledWith("/api/infrastructure/agents?archived=1")
    await filterByState("Видалено")
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith("/api/infrastructure/agents?archived=1"))
  })

  it("saves the enable switch instantly and keeps the other controls enabled while it is pending", async () => {
    serve([agent(), agent({ ID: "a2", Name: "Львів", Priority: 20 })])
    let finish: (value: Agent) => void = () => undefined
    apiPut.mockImplementation(() => new Promise<Agent>((resolve) => { finish = resolve }))
    render(<AgentsPage />)
    await row("Київ")
    const first = screen.getByRole("switch", { name: "Кластер «Київ» увімкнено" })
    const second = screen.getByRole("switch", { name: "Кластер «Львів» увімкнено" })
    fireEvent.click(first)
    expect(first).toHaveAttribute("aria-checked", "false")
    expect(first).toBeEnabled()
    expect(second).toBeEnabled()
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith("/api/infrastructure/agents/a1", { Enabled: false }))
    await act(async () => finish(agent({ Enabled: false })))
    expect(first).toHaveAttribute("aria-checked", "false")
  })

  it("rolls the switch back with a message when the save fails", async () => {
    serve([agent()])
    apiPut.mockRejectedValue(new ApiError(409, null, "x", undefined, 71415))
    render(<AgentsPage />)
    await row("Київ")
    fireEvent.click(screen.getByRole("switch", { name: "Кластер «Київ» увімкнено" }))
    await waitFor(() => expect(screen.getByRole("switch", { name: "Кластер «Київ» увімкнено" })).toHaveAttribute("aria-checked", "true"))
  })

  it("enrolls an agent with a hidden token and maps the error code", async () => {
    serve([])
    apiPost.mockRejectedValueOnce(new ApiError(400, null, "x", undefined, 21414)).mockResolvedValueOnce(agent())
    render(<AgentsPage />)
    fireEvent.click(await screen.findByRole("button", { name: /Додати кластер/ }))
    const dialog = await screen.findByRole("dialog")
    const next = () => fireEvent.click(within(dialog).getByRole("button", { name: "Далі" }))
    const submit = () => fireEvent.click(within(dialog).getByRole("button", { name: "Додати" }))
    next()
    expect(await within(dialog).findByText("Вкажіть назву кластера, до 64 символів.")).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/^Назва/), { target: { value: "Київ" } })
    fireEvent.change(within(dialog).getByLabelText(/^Адреса/), { target: { value: "https://x" } })
    next()
    expect(await within(dialog).findByText(/хост:порт/)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/^Адреса/), { target: { value: "agent.test:443" } })
    next()
    const token = within(dialog).getByLabelText(/^Токен реєстрації/)
    expect(token).toHaveAttribute("type", "password")
    fireEvent.change(token, { target: { value: "secret" } })
    expect(apiPost).not.toHaveBeenCalled()
    submit()
    expect(await within(dialog).findByText("Агент відхилив токен реєстрації")).toBeInTheDocument()
    submit()
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(apiPost).toHaveBeenLastCalledWith("/api/infrastructure/agents", { Name: "Київ", Endpoint: "agent.test:443", EnrollmentToken: "secret", CAPEM: "", Enabled: true, Priority: 100 })
  })

  async function openMenu(name: string) {
    await row("Київ")
    fireEvent.pointerDown(screen.getByRole("button", { name: "Дії з кластером «Київ»" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name }))
  }

  it("blocks the delete while lab groups run", async () => {
    serve([agent({ Groups: 2 })])
    apiGet.mockImplementation((path: string) => path.includes("/delete-preview") ? Promise.resolve({ RunningGroups: 2, FutureReservations: [] }) : Promise.resolve({ Items: [agent({ Groups: 2 })] }))
    render(<AgentsPage />)
    await openMenu("Видалити")
    expect(await screen.findByText("Кластер «Київ» не можна видалити")).toBeInTheDocument()
    expect(apiDelete).not.toHaveBeenCalled()
  })

  it("lists future reservations in the delete confirmation and deletes with confirm=1", async () => {
    serve([agent()])
    apiGet.mockImplementation((path: string) => path.includes("/delete-preview")
      ? Promise.resolve({ RunningGroups: 0, FutureReservations: [{ ReservationID: "r1", EventID: "e1", EventName: "Осінній CTF", CPUMillicores: 2000, MemoryBytes: 2 * 1024 ** 3, StartsAt: "2099-01-01T10:00:00Z", EndsAt: "2099-01-01T12:00:00Z" }] })
      : Promise.resolve({ Items: [agent()] }))
    apiDelete.mockResolvedValue({})
    render(<AgentsPage />)
    await openMenu("Видалити")
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"))
    expect(within(dialog).getByText("Осінній CTF")).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: "Видалити" }))
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith("/api/infrastructure/agents/a1?confirm=1"))
  })

  it("removes the stored CA only after a danger confirmation, with ClearCA", async () => {
    serve([agent({ HasCA: true })])
    apiPut.mockResolvedValue(agent({ HasCA: false }))
    render(<AgentsPage />)
    await openMenu("Прибрати сертифікат CA")
    const dialog = await screen.findByRole("dialog")
    expect(apiPut).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Прибрати" }))
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith("/api/infrastructure/agents/a1", { ClearCA: true }))
  })

  it("sends only the changed fields from the edit dialog", async () => {
    serve([agent()])
    apiPut.mockResolvedValue(agent({ Priority: 5 }))
    render(<AgentsPage />)
    await openMenu("Змінити")
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(/^Пріоритет/), { target: { value: "5" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Зберегти" }))
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith("/api/infrastructure/agents/a1", { Priority: 5 }))
  })

  it("disables visible Save for equivalent agent values and preserves an edit made while saving", async () => {
    serve([agent()])
    let resolve!: (value: Agent) => void
    apiPut.mockReturnValue(new Promise<Agent>((done) => { resolve = done }))
    render(<AgentsPage />)
    await openMenu("Змінити")
    const dialog = await screen.findByRole("dialog")
    const input = within(dialog).getByLabelText(/^Пріоритет/)
    expect(within(dialog).getByRole("button", { name: "Зберегти" })).toBeDisabled()
    fireEvent.submit(input.closest("form")!)
    expect(apiPut).not.toHaveBeenCalled()
    expect(dialog).toBeInTheDocument()
    fireEvent.change(input, { target: { value: "010" } })
    expect(within(dialog).getByRole("button", { name: "Зберегти" })).toBeDisabled()
    fireEvent.change(input, { target: { value: "5" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Зберегти" }))
    fireEvent.change(input, { target: { value: "6" } })
    resolve(agent({ Priority: 5 }))
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Зберегти" })).toBeEnabled())
    expect(input).toHaveValue(6)
  })

  it("hides the write actions without infrastructure.write", async () => {
    permissions = ["infrastructure.read"]
    serve([agent()])
    render(<AgentsPage />)
    await row("Київ")
    expect(screen.queryByRole("button", { name: /Додати кластер/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Дії з кластером «Київ»" })).not.toBeInTheDocument()
    expect(screen.getByRole("switch", { name: "Кластер «Київ» увімкнено" })).toBeDisabled()
  })
})

describe("agents filters and menu", () => {
  it("filters by search text and by state", async () => {
    serve([agent({ ID: "a1", Name: "Київ" }), agent({ ID: "a2", Name: "Львів", Enabled: false }), agent({ ID: "a3", Name: "Харків", Tenant: "tenant-x" })])
    render(<AgentsPage />)
    await row("Київ")
    const search = () => screen.getByRole("searchbox", { name: "Пошук кластера" })
    fireEvent.change(search(), { target: { value: "tenant-x" } })
    await waitFor(() => expect(screen.queryByText("Київ")).not.toBeInTheDocument())
    expect(screen.getByText("Харків")).toBeInTheDocument()
    fireEvent.change(search(), { target: { value: "" } })
    await row("Київ")
    await filterByState("Вимкнено")
    await waitFor(() => expect(screen.queryByText("Київ")).not.toBeInTheDocument())
    expect(screen.getByText("Львів")).toBeInTheDocument()
  })

  it("keeps the dangerous actions apart from the ordinary ones in the menu", async () => {
    serve([agent({ HasCA: true })])
    render(<AgentsPage />)
    await row("Київ")
    fireEvent.pointerDown(screen.getByRole("button", { name: "Дії з кластером «Київ»" }), { button: 0, ctrlKey: false })
    const menu = await screen.findByRole("menu")
    const items = within(menu).getAllByRole("menuitem").map((item) => item.textContent)
    expect(items.indexOf("Видалити")).toBeGreaterThan(items.findIndex((text) => /ключ/i.test(text ?? "")))
    expect(within(menu).getByText("Небезпечні дії")).toBeInTheDocument()
  })
})
