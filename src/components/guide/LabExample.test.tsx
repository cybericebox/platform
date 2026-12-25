import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/api/exercises/archive", () => ({ getImportExampleDocument: vi.fn() }))
import { getImportExampleDocument } from "@/api/exercises/archive"
import { GUIDE_LOADERS } from "@/content/guide/registry"
import { GuideProse } from "./GuideProse"

const load = vi.mocked(getImportExampleDocument)
const writeText = vi.fn().mockResolvedValue(undefined)
const names = async (lang: "uk" | "en") => [...(await GUIDE_LOADERS[lang].pryklady()).html.matchAll(/data-guide-example="([a-z-]+)"/g)].map((m) => m[1])

describe("laboratory examples", () => {
  beforeEach(() => {
    load.mockReset()
    writeText.mockClear()
    vi.stubGlobal("navigator", { clipboard: { writeText } })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it("have the same thirteen places in both languages", async () => {
    const uk = await names("uk")
    expect(uk).toHaveLength(13)
    expect(await names("en")).toEqual(uk)
  })

  it("show the file of the server in its place and copy it, asking once", async () => {
    load.mockResolvedValue({ Yaml: "", Json: "", Examples: [{ Name: "pivot", TitleUK: "", TitleEN: "", Text: "schema: pivot" }, { Name: "own-dns", TitleUK: "", TitleEN: "", Text: "schema: dns" }] })
    render(<GuideProse html={'<p>a</p><div data-guide-example="pivot"></div><p>b</p><div data-guide-example="own-dns"></div>'} />)
    expect(await screen.findByText("schema: pivot")).toBeInTheDocument()
    expect(screen.getByText("schema: dns")).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Копіювати pivot.yaml" }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith("schema: pivot"))
  })

  it("show the shared load error, and ask for nothing on a page without examples", async () => {
    render(<GuideProse html="<p>a</p>" />)
    expect(load).not.toHaveBeenCalled()
    cleanup()
    load.mockRejectedValue(new Error("down"))
    render(<GuideProse html={'<div data-guide-example="pivot"></div>'} />)
    expect(await screen.findByText("Не вдалося завантажити приклад документа")).toBeInTheDocument()
  })
})
