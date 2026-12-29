// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, expect, it, vi } from "vitest"
import type { BrainInference } from "@/api/brain"

const api = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), reset: vi.fn(), check: vi.fn() }))
vi.mock("@/api/brain", () => ({ getBrainInference: api.get, setBrainInference: api.set, resetBrainInference: api.reset, checkBrainInference: api.check }))

import { clearPageCache } from "@/lib/pageCache"
import { BrainModels, ModelsDialog } from "./BrainModels"
import { changeOf, draftOf, draftProblems } from "./inferenceForm"

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", "") }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open") }
})
afterEach(() => { cleanup(); vi.resetAllMocks(); clearPageCache() })

const own: BrainInference = { Supported: true, Changeable: true, KeySet: true, Source: "custom", Protocol: "anthropic", BaseURL: "https://models.example.org", Model: "big", Preset: "anthropic", Revision: "3", RoleModels: {}, Roles: ["conversation", "machines"], UpdatedAt: null }

it("sends only what changed, and the key again with a new address", () => {
  expect(changeOf(own, { ...draftOf(own), model: "bigger" })).toEqual({ Model: "bigger" })
  const moved = { ...draftOf(own), address: "https://other.example.org" }
  expect(draftProblems(own, moved).AccessKey).toBe("required")
  expect(changeOf(own, { ...moved, key: "k" })).toEqual({ BaseURL: "https://other.example.org", AccessKey: "k" })
  expect(draftProblems(own, { ...draftOf(own), address: "http://a.example" }).BaseURL).toBe("https")
})

it("shows one line, and nothing when the brain has no such setting", async () => {
  api.get.mockResolvedValueOnce(own)
  render(<BrainModels />)
  expect(await screen.findByText("Власний · models.example.org · big")).toBeTruthy()
  cleanup()
  api.get.mockResolvedValueOnce({ ...own, Supported: false })
  const { container } = render(<BrainModels />)
  await waitFor(() => expect(container.textContent).toBe(""))
})

it("keeps the key field empty and puts a refusal at its field", async () => {
  const { ApiError } = await import("@/api/client")
  api.set.mockRejectedValue(new ApiError(400, { Status: { Code: 23630, Context: { field: "AccessKey", reason: "KEY_INVALID" } } }))
  render(<ModelsDialog now={own} onClose={vi.fn()} onDone={vi.fn()} />)
  const key = document.getElementById("brain-models-key") as HTMLInputElement
  expect(key.value).toBe("")
  expect(key.placeholder).toBe("Ключ задано")
  // A stored key is never read back: nothing to show until one is typed.
  expect(screen.queryByRole("button", { name: "Показати" })).toBeNull()
  fireEvent.change(key, { target: { value: "x" } })
  expect(screen.getByRole("button", { name: "Показати" })).toBeTruthy()
  fireEvent.change(key, { target: { value: "" } })
  expect(screen.getByRole("radiogroup", { name: "Постачальник" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  expect(await screen.findByText("Некоректний ключ.")).toBeTruthy()
  expect(api.set).toHaveBeenCalledWith({}, "3")
})

it("offers the reset inside the dialog and only for an own setting", async () => {
  api.get.mockResolvedValueOnce(own)
  api.reset.mockResolvedValue({ ...own, Source: "default" })
  render(<BrainModels />)
  await screen.findByText("Власний · models.example.org · big")
  expect(screen.queryByRole("button", { name: "Повернути за замовчуванням" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Змінити" }))
  fireEvent.click(screen.getByRole("button", { name: "Повернути за замовчуванням" }))
  fireEvent.click(screen.getByRole("button", { name: "Повернути", hidden: true }))
  await waitFor(() => expect(api.reset).toHaveBeenCalledWith("3"))
})

it("says why it cannot be changed", async () => {
  api.get.mockResolvedValueOnce({ ...own, Changeable: false })
  render(<BrainModels />)
  expect(await screen.findByText("Моделі задано на сервері Cyber Brain, тут вони не змінюються.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Змінити" })).toBeNull()
})

it("starts the form again from what somebody else saved", async () => {
  const { ApiError } = await import("@/api/client")
  api.get.mockResolvedValueOnce(own).mockResolvedValue({ ...own, Model: "theirs", Revision: "4" })
  api.set.mockRejectedValueOnce(new ApiError(409, { Status: { Code: 73631 } }, "", undefined, 73631))
  render(<BrainModels />)
  fireEvent.click(await screen.findByRole("button", { name: "Змінити" }))
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  expect(await screen.findByText("Налаштування змінив хтось інший. Показано нові.")).toBeTruthy()
  expect((document.getElementById("brain-models-model") as HTMLInputElement).value).toBe("theirs")
})

it("keeps a well-known address folded and asks for the key again with a new one", () => {
  render(<ModelsDialog now={{ ...own, BaseURL: "https://api.anthropic.com" }} onClose={vi.fn()} onDone={vi.fn()} />)
  expect(document.getElementById("brain-models-address")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Адреса · api.anthropic.com" }))
  fireEvent.change(document.getElementById("brain-models-address")!, { target: { value: "https://other.example.org" } })
  expect((document.getElementById("brain-models-key") as HTMLInputElement).placeholder).toBe("Введіть ключ ще раз")
  fireEvent.click(screen.getByRole("button", { name: "Зберегти" }))
  expect(screen.getByText("Для нової адреси введіть ключ ще раз.")).toBeTruthy()
})
