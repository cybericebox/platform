import { fireEvent, render, screen } from "@testing-library/react"
import { Puzzle } from "lucide-react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SideMenu, type SideGroup } from "./SideMenu"

// The choices are kept only with the person's consent.
vi.mock("@host/lib/consent", () => ({ functionalAllowed: () => true }))

const groups: SideGroup[] = ["one", "two"].map((id) => ({ id, label: id, icon: Puzzle, items: [{ href: `/${id}`, label: `page ${id}`, icon: Puzzle }] }))
const menu = (back?: { href: string; label: string }) => (
  <SideMenu ariaLabel="menu" navLabel="sections" head="head" items={[]} groups={groups} activeGroupID="one" pathname="/one" back={back} account={<button type="button">account</button>} storageKey="k" labels={{ fold: "fold", unfold: "unfold", close: "close", pin: "pin", unpin: "unpin" }} foldable />
)

// jsdom is 1024 wide, a tablet: these cases are of a wide screen.
describe("side menu", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {}})))
  afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear() })
  it("opens the group of the page, one group at a time", () => {
    render(menu())
    expect(screen.getByRole("button", { name: "one" })).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByRole("button", { name: "two" }))
    expect(screen.getByRole("button", { name: "two" })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("button", { name: "one" })).toHaveAttribute("aria-expanded", "false")
  })

  it("keeps its button in the row of the mark and the name, whatever stands under them", () => {
    const { container } = render(<SideMenu ariaLabel="menu" navLabel="sections" head={<span>mark and name</span>} headUnder={<span>countdown</span>} items={[]} pathname="/one" storageKey="k" labels={{ fold: "fold", unfold: "unfold", close: "close", pin: "pin", unpin: "unpin" }} foldable />)
    const row = container.querySelector(".ib-admin-side__row")!
    expect([...row.children].map((child) => child.textContent)).toContain("mark and name")
    expect(row.contains(screen.getByRole("button", { name: "fold" }))).toBe(true)
    expect(row.textContent).not.toContain("countdown")
    expect(container.querySelector(".ib-admin-side__under")).toHaveTextContent("countdown")
  })

  it("folds to icons and unfolds on a group", () => {
    const { container } = render(menu())
    fireEvent.click(screen.getByRole("button", { name: "fold" }))
    expect(container.querySelector("aside")).toHaveAttribute("data-folded")
    fireEvent.click(screen.getByRole("button", { name: "two" }))
    expect(container.querySelector("aside")).not.toHaveAttribute("data-folded")
  })

  it("parts a ruled bottom by lines, with none for a missing way back", () => {
    const ruled = (back?: { href: string; label: string }) => <SideMenu ariaLabel="menu" navLabel="sections" head="head" items={[]} pathname="/one" ruledFoot foot={<button type="button">preview</button>} back={back} account={<button type="button">account</button>} storageKey="k" labels={{ fold: "fold", unfold: "unfold", close: "close", pin: "pin", unpin: "unpin" }} />
    const names = () => [...document.querySelector(".ib-admin-side__foot")!.children].map((child) => child.tagName === "HR" ? "-" : child.textContent)
    const { rerender } = render(ruled({ href: "https://admin.example.test/", label: "back" }))
    // The site's own row opens the bottom with no line over it.
    expect(names()).toEqual(["preview", "-", "back", "-", "account"])
    expect(document.querySelector(".ib-admin-side__foot")).toHaveClass("is-ruled")
    rerender(ruled())
    expect(names()).toEqual(["preview", "-", "account"])
  })

  it("names the inbox and the account in the folded menu, and leaves their keys to them", async () => {
    const press = vi.fn()
    render(<SideMenu ariaLabel="menu" navLabel="sections" head="head" items={[]} pathname="/one" storageKey="k" foldable labels={{ fold: "fold", unfold: "unfold", close: "close", pin: "pin", unpin: "unpin" }}
      account={<button type="button" className="ib-admin-side__user" aria-label="menu of the account" onClick={press}><span className="ib-admin-side__person"><b>Name Surname</b></span></button>} />)
    fireEvent.click(screen.getByRole("button", { name: "fold" }))
    const account = screen.getByRole("button", { name: "menu of the account" })
    fireEvent.focus(account)
    expect(await screen.findByRole("tooltip", { hidden: true })).toHaveTextContent("Name Surname")
    expect(fireEvent.keyDown(account, { key: "Enter" })).toBe(true)
    fireEvent.click(account)
    expect(press).toHaveBeenCalled()
  })

  it("has the way back above the account, and none without an origin", () => {
    const { rerender } = render(menu())
    expect(screen.queryByRole("link", { name: "back" })).not.toBeInTheDocument()
    rerender(menu({ href: "https://admin.example.test/", label: "back" }))
    const back = screen.getByRole("link", { name: "back" })
    expect(back.compareDocumentPosition(screen.getByRole("button", { name: "account" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe("side menu on a tablet", () => {
  const tablet = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 768px)", addEventListener: () => {}, removeEventListener: () => {} }))
  afterEach(() => { vi.unstubAllGlobals(); window.localStorage.clear() })
  const aside = (container: HTMLElement) => container.querySelector("aside")!

  it("starts as icons, opens a group over the page and closes after a choice", () => {
    tablet()
    const { container } = render(menu())
    expect(aside(container)).toHaveAttribute("data-folded")
    fireEvent.click(screen.getByRole("button", { name: "two" }))
    expect(aside(container)).not.toHaveAttribute("data-folded")
    expect(aside(container)).toHaveAttribute("data-overlay")
    expect(screen.getByRole("button", { name: "two" })).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByRole("link", { name: "page two" }))
    expect(aside(container)).toHaveAttribute("data-folded")
  })

  it("closes on Escape, and leaves the wide screen's choice alone", () => {
    tablet()
    window.localStorage.setItem("k", "1")
    const { container } = render(menu())
    fireEvent.click(screen.getByRole("button", { name: "unfold" }))
    expect(aside(container)).toHaveAttribute("data-overlay")
    fireEvent.keyDown(document, { key: "Escape" })
    expect(aside(container)).toHaveAttribute("data-folded")
    expect(window.localStorage.getItem("k")).toBe("1")
  })

  it("stays beside the page when pinned, remembered for this width", () => {
    tablet()
    const first = render(menu())
    fireEvent.click(screen.getByRole("button", { name: "unfold" }))
    fireEvent.click(screen.getByRole("button", { name: "pin" }))
    expect(aside(first.container)).not.toHaveAttribute("data-overlay")
    first.unmount()
    const again = render(menu())
    expect(aside(again.container)).not.toHaveAttribute("data-folded")
    expect(window.localStorage.getItem("k")).toBeNull()
    expect(screen.queryByRole("button", { name: "fold" })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "unpin" }))
    expect(aside(again.container)).toHaveAttribute("data-folded")
  })
})
