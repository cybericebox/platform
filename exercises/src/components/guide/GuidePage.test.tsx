import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("@/api/exercises/archive", () => ({ getImportExampleDocument: vi.fn(() => Promise.resolve({ Yaml: "schema: y", Json: "{}" })) }))
const getFormatGuide = vi.fn()
vi.mock("@/api/exercises/formatGuide", () => ({ getFormatGuide: (lang: string) => getFormatGuide(lang) }))

import { GUIDE_LOADERS, GUIDE_ORDER, guideHref, type GuidePageSlug } from "@/content/guide/registry"
import { switchLanguage } from "@/i18n/switchLanguage"
import { t } from "@/i18n/t"
import { GuidePage } from "./GuidePage"

async function renderPage(slug: GuidePageSlug) {
  const { html, lead } = await GUIDE_LOADERS.uk[slug]()
  render(<GuidePage slug={slug} html={html} lead={lead} />)
  return { html, lead }
}

describe("guide pages", () => {
  beforeEach(() => { push.mockClear(); getFormatGuide.mockReset(); getFormatGuide.mockImplementation((lang: string) => Promise.resolve({ Version: "v", Language: lang, Text: `format ${lang}` })); vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } }) })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it.each(GUIDE_ORDER)("renders %s with title, lead, content, nav and pager", async (slug) => {
    const { html, lead } = await renderPage(slug)
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t(`exercises.guide.title.${slug}`))
    if (lead) expect(screen.getByText(lead.replace(/<[^>]+>/g, ""))).toBeInTheDocument()
    // a prose marker: the first heading or paragraph of the content is on the page
    const marker = />([^<>]{20,})</.exec(html)![1].slice(0, 30)
    expect(document.body.textContent?.replaceAll("\u00A0", " ")).toContain(marker.replaceAll("\u00A0", " "))
    if (/<table/.test(html)) expect(document.querySelector(".g-tablewrap table")).not.toBeNull()

    const nav = screen.getByRole("navigation", { name: t("exercises.guide.navLabel") })
    const links = within(nav).getAllByRole("link")
    expect(links).toHaveLength(GUIDE_ORDER.length)
    const current = links.filter((link) => link.getAttribute("aria-current") === "page")
    expect(current).toHaveLength(1)
    expect(current[0].getAttribute("href")?.replace(/(.)\/$/, "$1")).toBe(guideHref(slug).replace(/(.)\/$/, "$1"))

    const pager = screen.queryByRole("navigation", { name: t("exercises.guide.pagerLabel") })
    if (slug === "index") expect(pager).toBeNull()
    else expect(pager).not.toBeNull()
    expect(screen.queryByRole("button", { name: t("exercises.guide.copyLlm") }) !== null).toBe(slug === "index")
  })

  it("shows the English text after a language switch, in place", async () => {
    const uk = await GUIDE_LOADERS.uk.zavdannia()
    const en = await GUIDE_LOADERS.en.zavdannia()
    await renderPage("zavdannia")
    expect(screen.getByText(uk.lead)).toBeInTheDocument()
    await act(() => switchLanguage("en"))
    expect(await screen.findByText(en.lead)).toBeInTheDocument()
    expect(screen.queryByText(uk.lead)).toBeNull()
    await act(() => switchLanguage("uk"))
    expect(screen.getByText(uk.lead)).toBeInTheDocument()
  })

  it("links the pager to the neighbours (overview before the first page, none after the last)", async () => {
    await renderPage("zavdannia")
    const pager = screen.getByRole("navigation", { name: t("exercises.guide.pagerLabel") })
    const hrefs = within(pager).getAllByRole("link").map((link) => link.getAttribute("href")?.replace(/(.)\/$/, "$1"))
    expect(hrefs).toEqual(["/guide", "/guide/variant"])
    cleanup()
    await renderPage("rekomendatsii")
    expect(within(screen.getByRole("navigation", { name: t("exercises.guide.pagerLabel") })).getAllByRole("link")).toHaveLength(1)
  })

  // by its place: for two seconds after a copy the button is named by the outcome
  const copyForLlm = () => fireEvent.click(document.querySelector<HTMLButtonElement>(".g-head .g-copy")!)
  const shown = (key: "exercises.guide.copied" | "exercises.guide.copyFailed" | "exercises.guide.copying") => screen.findByText(t(key), { selector: ".g-copy__now" })

  it("asks the server for the format text in the page's language and copies it", async () => {
    await renderPage("index")
    expect(getFormatGuide).not.toHaveBeenCalled()
    copyForLlm()
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith("format uk"))
    expect(await shown("exercises.guide.copied")).toBeInTheDocument()

    await act(() => switchLanguage("en"))
    copyForLlm()
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith("format en"))
    await act(() => switchLanguage("uk"))
  })

  it("shows the operation on the disabled button while the text loads", async () => {
    let arrive: (value: unknown) => void = () => {}
    getFormatGuide.mockReturnValue(new Promise((resolve) => { arrive = resolve }))
    await renderPage("index")
    copyForLlm()
    expect(await shown("exercises.guide.copying")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: t("exercises.guide.copying") })).toBeDisabled()
    await act(async () => arrive({ Version: "v", Language: "uk", Text: "late" }))
    expect(await shown("exercises.guide.copied")).toBeInTheDocument()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("late")
  })

  it("starts the clipboard write inside the click where the browser takes a promise", async () => {
    let written: Promise<Blob> | undefined
    const write = vi.fn(async () => { await written })
    vi.stubGlobal("ClipboardItem", class { constructor(items: Record<string, Promise<Blob>>) { written = items["text/plain"] } })
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } })
    await renderPage("index")
    copyForLlm()
    expect(write).toHaveBeenCalledTimes(1)
    expect(await shown("exercises.guide.copied")).toBeInTheDocument()
    expect((await written!).size).toBe("format uk".length)
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
  })

  it("says so when the text does not arrive", async () => {
    getFormatGuide.mockRejectedValue(new Error("offline"))
    await renderPage("index")
    copyForLlm()
    expect(await shown("exercises.guide.copyFailed")).toBeInTheDocument()
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
  })

  it("renders the examples component in place of the marker on the archive page", async () => {
    await renderPage("arkhiv")
    expect(await screen.findByText("schema: y")).toBeInTheDocument()
    expect(document.querySelector("[data-guide-examples]")).toBeNull()
  })

  it("sends clicks on internal guide links through the router", async () => {
    await renderPage("index")
    const link = document.querySelector<HTMLAnchorElement>('.g-prose a[href^="/guide/"]')!
    fireEvent.click(link)
    expect(push).toHaveBeenCalledWith(link.getAttribute("href"))
    push.mockClear()
    fireEvent.click(link, { ctrlKey: true })
    expect(push).not.toHaveBeenCalled()
  })
})
