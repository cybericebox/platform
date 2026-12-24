import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import Page from "./page"

const apiGet = vi.fn()
vi.mock("@/api/client", async (original) => ({ ...await original<typeof import("@/api/client")>(), apiGet: (...args: unknown[]) => apiGet(...args) }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: () => true }) }))
// The interface in English: everything a row shows follows it.
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/lib/language", async (original) => ({ ...(await original<object>()), getLang: () => "en", getLocale: () => "en-GB" }))

const setting = (key: string, value: unknown, uk: string, en: string) => ({ ID: key, Key: key, Value: value, Description: { Uk: uk, En: en }, RequiredPermission: "", CreatedAt: "", UpdatedAt: "" })

describe("platform settings page in the interface language", () => {
  beforeEach(() => apiGet.mockResolvedValue([setting("first", "alpha.example", "Опис перший", "First meaning"), setting("second", "beta", "Опис другий", "Second meaning")]))
  const search = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name: "admin.settings.search" }), { target: { value: text } })

  it("shows the description in the interface language and searches it", async () => {
    render(<Page />)
    expect(await screen.findByText("First meaning")).toBeInTheDocument()
    expect(screen.queryByText("Опис перший")).not.toBeInTheDocument()
    search("second mean")
    expect(screen.getByText("Second meaning")).toBeInTheDocument()
    expect(screen.queryByText("First meaning")).not.toBeInTheDocument()
  })

  it("searches the shown value too", async () => {
    render(<Page />)
    await screen.findByText("First meaning")
    search("alpha.exa")
    expect(screen.getByText("First meaning")).toBeInTheDocument()
    expect(screen.queryByText("Second meaning")).not.toBeInTheDocument()
  })
})
