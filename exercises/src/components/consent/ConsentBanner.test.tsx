import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { openConsentSettings } from "@/lib/consent"
import { ConsentBanner } from "./ConsentBanner"

const clear = () => { document.cookie = "cib_consent=; path=/; max-age=0" }
const banner = () => screen.getByRole("dialog", { name: "Згода на використання файлів cookie" })
const panel = () => screen.getByRole("dialog", { name: "Налаштування файлів cookie" })
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

describe("ConsentBanner", () => {
  afterEach(clear)

  it(`asks with a general line, the policy link, "Customize", "Necessary only" and "Accept all"`, () => {
    render(<ConsentBanner gaId="G-TEST" />)
    expect(banner()).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Політика файлів cookie (відкриється в новій вкладці)" })).toHaveAttribute("href", "https://example.test/cookies")
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Налаштувати", "Лише необхідні", "Прийняти всі"])
  })

  it("necessary only refuses in one click", () => {
    render(<ConsentBanner gaId="G-TEST" />)
    click("Лише необхідні")
    expect(document.cookie).toContain("cib_consent=analytics:denied")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("is hidden once a choice exists", () => {
    document.cookie = "cib_consent=analytics:denied,functional:denied; path=/"
    render(<ConsentBanner gaId="G-TEST" />)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("asks without GA too (the functional category), with no analytics switch", () => {
    render(<ConsentBanner gaId="" />)
    click("Налаштувати")
    expect(screen.queryByRole("switch", { name: "Аналітика" })).toBeNull()
    expect(screen.getByRole("switch", { name: "Функціональні" })).not.toBeChecked()
    click("Зберегти вибір")
    expect(document.cookie).toContain("cib_consent=analytics:denied,functional:denied")
  })

  it("accept all grants analytics and hides", () => {
    render(<ConsentBanner gaId="G-TEST" />)
    fireEvent.keyDown(banner(), { key: "Escape" })
    expect(banner()).toBeInTheDocument()
    click("Прийняти всі")
    expect(document.cookie).toContain("cib_consent=analytics:granted")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("customize: necessary is locked on, analytics starts off; save choice keeps it off", () => {
    render(<ConsentBanner gaId="G-TEST" />)
    click("Налаштувати")
    expect(panel()).toHaveFocus()
    const [necessary, , analytics] = screen.getAllByRole("switch")
    expect(necessary).toBeChecked()
    expect(necessary).toBeDisabled()
    expect(analytics).not.toBeChecked()
    click("Зберегти вибір")
    expect(document.cookie).toContain("cib_consent=analytics:denied")
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("customize: save choice with analytics on grants it", () => {
    render(<ConsentBanner gaId="G-TEST" />)
    click("Налаштувати")
    fireEvent.click(screen.getByRole("switch", { name: "Аналітика" }))
    click("Зберегти вибір")
    expect(document.cookie).toContain("cib_consent=analytics:granted")
  })

  it(`the panel has only "Save choice" and "Accept all"; saving with analytics off drops _ga; Esc steps back without consent`, () => {
    document.cookie = "_ga=GA1.1.1; path=/"
    render(<ConsentBanner gaId="G-TEST" />)
    click("Налаштувати")
    fireEvent.keyDown(panel(), { key: "Escape" })
    expect(banner()).toBeInTheDocument()
    expect(document.cookie).not.toContain("cib_consent")
    click("Налаштувати")
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Зберегти вибір", "Прийняти всі"])
    expect(screen.queryByRole("button", { name: "Відхилити всі" })).toBeNull()
    click("Зберегти вибір")
    expect(document.cookie).toContain("cib_consent=analytics:denied")
    expect(document.cookie).not.toMatch(/(^|; )_ga=/)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it(`"Cookie settings" opens the panel with focus inside; Esc closes it unchanged`, () => {
    document.cookie = "cib_consent=analytics:granted,functional:denied; path=/"
    render(<ConsentBanner gaId="G-TEST" />)
    act(() => openConsentSettings())
    expect(panel()).toHaveFocus()
    expect(screen.getByRole("switch", { name: "Аналітика" })).toBeChecked()
    fireEvent.keyDown(panel(), { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.cookie).toContain("cib_consent=analytics:granted")
  })

  it("the policy link opens a new tab and keeps the panel and its unsaved toggles", () => {
    render(<ConsentBanner gaId="G-TEST" />)
    click("Налаштувати")
    fireEvent.click(screen.getByRole("switch", { name: "Аналітика" }))
    const link = screen.getByRole("link", { name: "Політика файлів cookie (відкриється в новій вкладці)" })
    expect(link).toHaveAttribute("target", "_blank")
    expect(link.getAttribute("rel")).toContain("noopener")
    fireEvent.click(link)
    expect(panel()).toBeInTheDocument()
    expect(screen.getByRole("switch", { name: "Аналітика" })).toBeChecked()
    expect(document.cookie).not.toContain("cib_consent")
  })
})

describe("ConsentBanner without GA", () => {
  afterEach(clear)

  it("opens the panel on request once a choice exists", () => {
    document.cookie = "cib_consent=analytics:denied,functional:denied; path=/"
    render(<ConsentBanner />)
    expect(screen.queryByRole("dialog")).toBeNull()
    act(() => openConsentSettings())
    expect(panel()).toBeInTheDocument()
  })

  it(`marks the policy link and the "Learn more" line as cfg-cookies, so the stylesheet hides them while the setting is empty`, () => {
    render(<ConsentBanner gaId="G-TEST" />)
    expect(screen.getByRole("link", { name: "Політика файлів cookie (відкриється в новій вкладці)" })).toHaveClass("cfg-cookies")
    click("Налаштувати")
    expect(panel().querySelector("p.cfg-cookies")?.textContent).toContain("Політика файлів cookie")
    expect(screen.getByRole("link", { name: "Політика файлів cookie (відкриється в новій вкладці)" })).toHaveClass("cfg-cookies")
  })
})
