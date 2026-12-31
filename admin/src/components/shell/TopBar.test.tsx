import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { TopBar } from "./TopBar"

const role = vi.hoisted(() => ({ value: "admin_viewer" as string }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ role: role.value, me: { FirstName: "Іра", LastName: "К", Email: "i@k.test", Picture: "" }, can: () => true }) }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
const catalog = vi.hoisted(() => ({ access: { IsAdmin: false, Events: [] as unknown[] } }))
vi.mock("@/api/client", () => ({ apiGet: vi.fn(async () => catalog.access), apiPost: vi.fn(), mediaUrl: (value: string) => value }))
vi.mock("@/lib/origins", () => ({ idOrigin: "https://id.test", exercisesOrigin: "https://ex.test" }))
vi.mock("@ui/user-menus/InboxButton", () => ({ InboxButton: () => <button>inbox</button> }))
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }))

describe("top bar", () => {
  beforeEach(() => {
    document.cookie = "cib_theme=; path=/; domain=.localhost; max-age=0"
    document.documentElement.dataset.theme = "light"
  })

  it("offers the catalog only to a person with access to it, as every site does", async () => {
    catalog.access = { IsAdmin: true, Events: [] }
    role.value = "admin"
    render(<TopBar crumbs={[]} />)
    await act(async () => {})
    fireEvent.keyDown(screen.getByRole("button", { name: "accountMenu.label" }), { key: "ArrowDown" })
    const catalogue = screen.getByRole("menuitem", { name: /accountMenu\.exercises.*ui\.link\.newTab/ })
    expect(catalogue).toHaveAttribute("target", "_blank")
    expect(catalogue).toHaveAttribute("rel", "noopener noreferrer")
    catalog.access = { IsAdmin: false, Events: [] }
  })

  it("on a screen without the side menu: the logo link stands where the menu button and the section were", () => {
    role.value = "user"
    render(<TopBar brand />)
    expect(screen.getAllByRole("link", { name: "CyberICEBox" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "admin.shell.openMenu" })).not.toBeInTheDocument()
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "inbox" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "accountMenu.label" })).toBeInTheDocument()
  })

  it("keeps Profile first without access to the catalog", () => {
    role.value = "admin"
    render(<TopBar crumbs={[]} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "accountMenu.label" }), { key: "ArrowDown" })
    expect(screen.queryByRole("menuitem", { name: "accountMenu.exercises" })).not.toBeInTheDocument()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "accountMenu.profile", "theme.labeltheme.system", "lang.labellang.uk", "feedback.link", "consent.menuLabel", "accountMenu.signOut",
    ])
  })

  it("keeps theme choices behind one expandable account row on every screen and preserves view-only badges", async () => {
    role.value = "admin_viewer"
    render(<TopBar crumbs={[{ label: "Заходи" }]} />)
    expect(screen.queryByRole("radiogroup", { name: "theme.label" })).not.toBeInTheDocument()
    expect(screen.queryByRole("radio")).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("button", { name: "accountMenu.label" }), { key: "ArrowDown" })
    const theme = screen.getByRole("menuitem", { name: /theme.label/ })
    expect(theme).toHaveTextContent("theme.system")
    expect(theme).toHaveAttribute("aria-expanded", "false")
    expect(theme.closest(".md\\:hidden")).toBeNull()
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument()
    expect(screen.getByText("admin.role.viewOnlyBadge")).toBeInTheDocument()
    fireEvent.click(theme)
    const light = await screen.findByRole("menuitemradio", { name: "theme.light" })
    expect(theme).toHaveAttribute("aria-expanded", "true")
    expect(light.closest('[role="menu"]')).toBe(theme.closest('[role="menu"]'))
    expect(screen.getByRole("menuitemradio", { name: "theme.system" })).toHaveAttribute("aria-checked", "true")
    fireEvent.click(screen.getByRole("menuitemradio", { name: "theme.dark" }))
    expect(document.documentElement.dataset.theme).toBe("dark")
    fireEvent.keyDown(screen.getByRole("button", { name: "accountMenu.label" }), { key: "ArrowDown" })
    expect(screen.getByRole("menuitem", { name: /theme.label/ })).toHaveTextContent("theme.dark")
    expect(screen.getByRole("menuitem", { name: /theme.label/ })).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument()
  })

  it("expands inline theme choices with Enter and closes them with ArrowLeft", async () => {
    role.value = "admin"
    render(<TopBar crumbs={[]} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "accountMenu.label" }), { key: "ArrowDown" })
    const theme = screen.getByRole("menuitem", { name: /theme.label/ })
    theme.focus()
    fireEvent.keyDown(theme, { key: "Enter" })
    const light = await screen.findByRole("menuitemradio", { name: "theme.light" })
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(3)
    light.focus()
    fireEvent.keyDown(light, { key: "ArrowLeft" })
    await waitFor(() => expect(theme).toHaveFocus())
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument()
    fireEvent.keyDown(theme, { key: "Escape" })
    await waitFor(() => expect(screen.getByRole("button", { name: "accountMenu.label" })).toHaveFocus())
  })

  it("shows the path to the page: links up to it, the page itself as current text, never a heading", () => {
    role.value = "admin"
    render(<TopBar crumbs={[{ label: "Заходи", href: "/events" }, { label: "Новий захід" }]} />)
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Заходи" })).toHaveAttribute("href", "/events")
    expect(screen.getByText("Новий захід")).toHaveAttribute("aria-current", "page")
    expect(screen.queryByRole("link", { name: "Новий захід" })).not.toBeInTheDocument()
  })

  it("links every step of a deep path except the page itself", () => {
    render(<TopBar crumbs={[{ label: "Помилки", href: "/logs/errors" }, { label: "Назва обʼєкта", href: "/logs/errors/object" }, { label: "Контрольна перевірка доставки CIB-NOTIFY-20261015-e8605811" }]} />)
    expect(screen.getByRole("link", { name: "Помилки" })).toHaveAttribute("href", "/logs/errors")
    expect(screen.getByRole("link", { name: "Назва обʼєкта" })).toHaveAttribute("href", "/logs/errors/object")
    expect(screen.getByText(/CIB-NOTIFY/)).toHaveAttribute("aria-current", "page")
    expect(screen.queryByRole("link", { name: /CIB-NOTIFY/ })).not.toBeInTheDocument()
  })

  it("a top-level page shows its section as plain text, not a link to itself", () => {
    role.value = "admin"
    render(<TopBar crumbs={[{ label: "Головна" }]} />)
    expect(screen.getByText("Головна")).toHaveAttribute("aria-current", "page")
    expect(screen.queryByRole("link", { name: "Головна" })).not.toBeInTheDocument()
  })
})
