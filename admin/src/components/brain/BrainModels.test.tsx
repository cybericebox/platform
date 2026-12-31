// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, expect, it, vi } from "vitest"
import type { BrainInference, BrainRoleInfo } from "@/api/brain"

const api = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), reset: vi.fn(), check: vi.fn(), setRole: vi.fn(), removeRole: vi.fn(), checkRole: vi.fn(), usage: vi.fn(), stats: vi.fn(), setStats: vi.fn() }))
vi.mock("@/api/brain", async (actual) => ({ ...(await actual<typeof import("@/api/brain")>()), getBrainInference: api.get, setBrainInference: api.set, resetBrainInference: api.reset, checkBrainInference: api.check,
  setBrainRole: api.setRole, removeBrainRole: api.removeRole, checkBrainRole: api.checkRole, getBrainUsage: api.usage, getStatsDefaults: api.stats, setStatsDefault: api.setStats }))

import { clearPageCache } from "@/lib/pageCache"
import { BrainModels } from "./BrainModels"
import { BrainUsage } from "./BrainUsage"
import { SolvingData } from "./SolvingData"
import { draftOf, draftProblems, mainChange, roleValue } from "./modelForm"

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", "") }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open") }
})
afterEach(() => { cleanup(); vi.resetAllMocks(); clearPageCache() })

const role_ = (Key: string, Group: string, Title: Record<string, string> | null, StandIn: BrainRoleInfo["StandIn"], over: Partial<BrainRoleInfo> = {}): BrainRoleInfo => ({ Key, Group, Title, About: null, StandIn, StandInRole: "", NeedsPictures: false, NotInUse: false, ...over })
const own: BrainInference = { Supported: true, Changeable: true, KeySet: true, Source: "custom", Protocol: "anthropic", BaseURL: "https://models.example.org", Model: "big", Preset: "anthropic", Revision: "3",
  RoleModels: {}, RoleServers: { second: { Protocol: "openai", BaseURL: "https://small.example.org", Model: "small", KeySet: true } }, UpdatedAt: null,
  RoleGroups: [{ Key: "one", Title: { uk: "Перша група", en: "First group" } }, { Key: "two", Title: { en: "Second group" } }],
  RoleList: [
    role_("first", "one", { uk: "Перша роль" }, "main_model"),
    role_("second", "one", { uk: "Друга роль" }, "other_role", { StandInRole: "first" }),
    role_("third", "two", { en: "Third role" }, "left_out", { NotInUse: true }),
    role_("fourth", "", null, ""),
  ] }

const row = (role: string) => document.querySelector(`[data-role="${role}"]`) as HTMLElement
const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value
const type = (id: string, text: string) => fireEvent.change(document.getElementById(id)!, { target: { value: text } })

it("sends only what changed of the main model, and the key again with a new address", () => {
  expect(mainChange(own, { ...draftOf(own, null), model: "bigger" })).toEqual({ Model: "bigger" })
  expect(mainChange(own, { ...draftOf(own, null), address: "https://other.example.org", key: "k" })).toEqual({ BaseURL: "https://other.example.org", AccessKey: "k" })
  expect(draftProblems({ ...draftOf(own, null), address: "http://a.example" }).BaseURL).toBe("https")
})

it("starts a new role at the server of the main model and keeps the stored key of a role left where it is", () => {
  expect(draftOf(own, "first")).toEqual({ protocol: "anthropic", address: "https://models.example.org", key: "", model: "" })
  expect(roleValue(own, "second", { ...draftOf(own, "second"), model: "tiny" })).toEqual({ Protocol: "openai", BaseURL: "https://small.example.org", Model: "tiny" })
  expect(roleValue(own, "second", { ...draftOf(own, "second"), address: "https://new.example.org" }).AccessKey).toBe("")
})

it("lists the main model and every role the brain names, with its own texts and groups", async () => {
  api.get.mockResolvedValue({ ...own, RoleServers: {} })
  render(<BrainModels />)
  await screen.findByText("Основна")
  expect([...document.querySelectorAll("[data-role]")].map((one) => one.getAttribute("data-role"))).toEqual(["main", "first", "second", "third", "fourth"])
  // A group or a role without a Ukrainian text shows the English one; without any, its key.
  expect(screen.getAllByRole("heading", { level: 3 }).map((one) => one.textContent)).toEqual(["Перша група", "Second group"])
  expect(within(row("main")).getByText("Anthropic · models.example.org")).toBeTruthy()
  expect(within(row("first")).getByText("Не задано, працює основна")).toBeTruthy()
  expect(within(row("second")).getByText("Не задано, працює «Перша роль»")).toBeTruthy()
  expect(within(row("third")).getByText("Third role")).toBeTruthy()
  expect(within(row("third")).getByText("Не задано, вимкнено")).toBeTruthy()
  expect(within(row("third")).getByText("Ще не підключено")).toBeTruthy()
  expect(within(row("fourth")).getByText("fourth")).toBeTruthy()
  expect(within(row("fourth")).getByRole("button", { name: "Задати модель" })).toBeTruthy()
})

it("saves one role alone", async () => {
  api.get.mockResolvedValue(own)
  api.setRole.mockResolvedValue({ ...own, RoleModels: { fourth: "brush" }, Revision: "4" })
  render(<BrainModels />)
  await screen.findByText("Основна")
  fireEvent.click(within(row("fourth")).getByRole("button", { name: "Задати модель" }))
  expect(value("brain-model-address")).toBe("https://models.example.org")
  type("brain-model-name", "brush")
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  await waitFor(() => expect(api.setRole).toHaveBeenCalledWith("fourth", { Protocol: "anthropic", BaseURL: "https://models.example.org", Model: "brush" }, "3"))
  expect(await within(row("fourth")).findByText("brush")).toBeTruthy()
  expect(api.set).not.toHaveBeenCalled()
})

it("removes a role that is set after a confirmation; an unset one has nothing to remove", async () => {
  api.get.mockResolvedValue(own)
  api.removeRole.mockResolvedValue({ ...own, RoleServers: {}, Revision: "4" })
  render(<BrainModels />)
  await screen.findByText("Основна")
  fireEvent.click(within(row("first")).getByRole("button", { name: "Задати модель" }))
  expect(screen.queryByRole("button", { name: "Прибрати" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
  fireEvent.click(within(row("second")).getByRole("button", { name: "Змінити модель" }))
  fireEvent.click(screen.getByRole("button", { name: "Прибрати" }))
  expect(screen.getByText("Прибрати модель «Друга роль»?")).toBeTruthy()
  fireEvent.click(screen.getAllByRole("button", { name: "Прибрати", hidden: true }).at(-1)!)
  await waitFor(() => expect(api.removeRole).toHaveBeenCalledWith("second", "3"))
})

it("puts a refusal at its field", async () => {
  const { ApiError } = await import("@/api/client")
  api.get.mockResolvedValue(own)
  api.set.mockRejectedValue(new ApiError(400, { Status: { Code: 23630, Context: { field: "AccessKey", reason: "KEY_INVALID" } } }))
  render(<BrainModels />)
  await screen.findByText("Основна")
  fireEvent.click(within(row("main")).getByRole("button", { name: "Змінити модель" }))
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  expect(await screen.findByText("Некоректний ключ.")).toBeTruthy()
})

it("starts the form again from what somebody else saved", async () => {
  const { ApiError } = await import("@/api/client")
  api.get.mockResolvedValueOnce(own).mockResolvedValue({ ...own, Model: "theirs", Revision: "4" })
  api.set.mockRejectedValueOnce(new ApiError(409, { Status: { Code: 73631 } }, "", undefined, 73631))
  render(<BrainModels />)
  await screen.findByText("Основна")
  fireEvent.click(within(row("main")).getByRole("button", { name: "Змінити модель" }))
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  expect(await screen.findByText("Налаштування змінив хтось інший. Показано нові.")).toBeTruthy()
  expect(value("brain-model-name")).toBe("theirs")
})

it("sets up no role before the main model is an own one, and nothing where the server is locked", async () => {
  api.get.mockResolvedValue({ ...own, Source: "none", Model: "", RoleServers: {} })
  render(<BrainModels />)
  await screen.findByText("Інші моделі можна задати після основної.")
  expect(within(row("first")).getByRole("button", { name: "Задати модель" })).toHaveProperty("disabled", true)
  cleanup(); clearPageCache()
  api.get.mockResolvedValue({ ...own, Changeable: false })
  render(<BrainModels />)
  await screen.findByText("Моделі задано на сервері Cyber Brain, тут вони не змінюються.")
  expect(screen.queryByRole("button", { name: "Змінити модель" })).toBeNull()
})

it("shows nothing when the brain has no such setting", async () => {
  api.get.mockResolvedValue({ ...own, Supported: false })
  const { container } = render(<BrainModels />)
  await waitFor(() => expect(container.textContent).toBe(""))
})

it("counts the use of 30 days and says why saves failed", async () => {
  api.usage.mockResolvedValue({ ChatsSince: null, NewChats: 14, Saved: 9, Authors: 5, NotSaved: [{ Code: 23630, Count: 2 }] })
  render(<BrainUsage />)
  expect(await screen.findByText("14")).toBeTruthy()
  expect(screen.getByText("авторів: 5")).toBeTruthy()
  const [from, to] = api.usage.mock.calls[0]
  expect(Date.parse(to) - Date.parse(from)).toBe(30 * 86_400_000)
})

it("saves what goes to Cyber Brain at once, and comes back after a failure", async () => {
  api.stats.mockResolvedValue({ Sources: [{ Source: "events", Mode: "final" }] })
  api.setStats.mockRejectedValue(new Error("no"))
  render(<SolvingData canWrite />)
  const off = await screen.findByRole("radio", { name: "Не надсилати" })
  fireEvent.click(off)
  expect(off.getAttribute("aria-checked")).toBe("true")
  await waitFor(() => expect(screen.getByRole("radio", { name: "Після заходу" }).getAttribute("aria-checked")).toBe("true"))
  expect(api.setStats).toHaveBeenCalledWith("events", "off")
})
