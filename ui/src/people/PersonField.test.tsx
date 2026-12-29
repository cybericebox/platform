import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: { email?: string }) => vars?.email ? `${key}: ${vars.email}` : key }))
vi.mock("./lookup", async (original) => ({ ...await original<typeof import("./lookup")>(), lookupPeople: vi.fn() }))

import { lookupPeople } from "./lookup"
import { PersonField } from "./PersonField"

const hit = { ID: "u7", FirstName: "Iryna", LastName: "Koval", EmailHint: "i***@example.test" }
const onChange = vi.fn()
const field = () => screen.getByRole("textbox", { name: "Person" })
const type = (value: string) => fireEvent.change(field(), { target: { value } })
const mount = (invite = false) => render(<PersonField id="p" invite={invite} aria-label="Person" onChange={onChange} />)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(lookupPeople).mockResolvedValue([])
})

describe("PersonField", () => {
  const me = { ID: "u1", FirstName: "Olena", LastName: "Koval", Email: "olena@example.test" }

  it("offers the person themself while the empty field has the focus, and takes them in one click", async () => {
    render(<PersonField id="p" self={me} aria-label="Person" onChange={onChange} />)
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    fireEvent.focus(field())
    const row = screen.getByRole("button", { name: /ui\.person\.me/ })
    type("Ir")
    expect(screen.queryByRole("button", { name: /ui\.person\.me/ })).not.toBeInTheDocument()
    type("")
    fireEvent.click(screen.getByRole("button", { name: /ui\.person\.me/ }))
    expect(row).toBeDefined()
    expect(onChange).toHaveBeenLastCalledWith({ UserID: "u1" }, "Olena Koval")
    expect(screen.getByRole("group", { name: "Olena Koval" })).toHaveTextContent("olena@example.test")
  })

  it("offers nobody where the person may not be chosen", () => {
    mount()
    fireEvent.focus(field())
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("searches from two letters on and names the chosen person by the account", async () => {
    vi.mocked(lookupPeople).mockResolvedValue([hit])
    mount()
    type("I")
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
    type("Ir")
    fireEvent.click(await screen.findByRole("button", { name: /Iryna Koval/ }))
    expect(lookupPeople).toHaveBeenCalledTimes(1)
    expect(lookupPeople).toHaveBeenCalledWith("Ir")
    expect(onChange).toHaveBeenLastCalledWith({ UserID: "u7" }, "Iryna Koval")
    expect(screen.getByRole("group", { name: "Iryna Koval" })).toHaveTextContent("i***@example.test")
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  })

  it("takes the choice back to an empty field", async () => {
    vi.mocked(lookupPeople).mockResolvedValue([hit])
    mount()
    type("Ir")
    fireEvent.click(await screen.findByRole("button", { name: /Iryna Koval/ }))
    fireEvent.click(screen.getByRole("button", { name: "ui.person.other" }))
    expect(field()).toHaveValue("")
    expect(onChange).toHaveBeenLastCalledWith(null, "")
  })

  it("counts a full address typed and not chosen, and nothing less", () => {
    mount()
    type("iryna@")
    expect(onChange).toHaveBeenLastCalledWith(null, "iryna@")
    type(" iryna@example.test ")
    expect(onChange).toHaveBeenLastCalledWith({ Email: "iryna@example.test" }, "iryna@example.test")
  })

  it("offers to invite an address nobody has only where the field invites", async () => {
    const first = mount()
    type("new@example.test")
    expect(await screen.findByText("ui.person.noAccount")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /ui\.person\.invite/ })).not.toBeInTheDocument()
    first.unmount()
    mount(true)
    type("new@example.test")
    fireEvent.click(await screen.findByRole("button", { name: "ui.person.invite: new@example.test" }))
    expect(onChange).toHaveBeenLastCalledWith({ Email: "new@example.test" }, "new@example.test")
    expect(screen.getByRole("group", { name: "new@example.test" })).toHaveTextContent("ui.person.willInvite")
  })

  it("takes a full address on the first Enter and sends the form only on the next one", async () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault())
    render(<form onSubmit={onSubmit}><PersonField id="p" invite aria-label="Person" onChange={onChange} /><button type="submit">go</button></form>)
    type("new@example.test")
    expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(false)
    await screen.findByRole("button", { name: /ui\.person\.invite/ })
    expect(screen.queryByRole("group")).not.toBeInTheDocument()
    expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(false)
    const chosen = screen.getByRole("group", { name: "new@example.test" })
    await waitFor(() => expect(chosen).toHaveFocus())
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.keyDown(chosen, { key: "Enter" })
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  const address = "iryna@example.test"
  const enterOn = async (items: (typeof hit)[], typed = address) => {
    vi.mocked(lookupPeople).mockResolvedValue(items)
    mount(true)
    type(typed)
    await screen.findByRole("list")
    fireEvent.keyDown(field(), { key: "Enter" })
  }

  it("takes the account of exactly the typed address on Enter, in any case of letters", async () => {
    await enterOn([{ ...hit, ID: "u1", EmailHint: "a***@example.test" }, { ...hit, EmailHint: "Iryna@Example.test" }], " IRYNA@example.TEST ")
    expect(onChange).toHaveBeenLastCalledWith({ UserID: "u7" }, "Iryna Koval")
  })

  it.each([
    ["a lone account whose name holds the address", { ...hit, FirstName: address, EmailHint: "ma…@evil.test" }],
    ["a lone account whose address only contains it", { ...hit, EmailHint: `not${address}` }],
    ["a lone account whose address is partly hidden", { ...hit, EmailHint: "ir…@example.test" }],
  ])("never takes %s: the typed address stays the choice", async (_, other) => {
    await enterOn([other])
    expect(onChange).toHaveBeenLastCalledWith({ Email: address }, address)
    expect(screen.getByRole("group", { name: address })).toHaveTextContent("ui.person.willInvite")
  })

  it("never counts a hidden address as equal, even typed as shown", async () => {
    await enterOn([{ ...hit, EmailHint: "ir…@example.test" }], "ir…@example.test")
    expect(onChange).not.toHaveBeenCalledWith({ UserID: "u7" }, expect.anything())
  })

  it("says that nobody fits a name, and that the search failed", async () => {
    const first = mount(true)
    type("Zed")
    expect(await screen.findByText("ui.person.nobody")).toBeInTheDocument()
    first.unmount()
    vi.mocked(lookupPeople).mockRejectedValue(new Error("offline"))
    mount(true)
    type("new@example.test")
    expect(await screen.findByText("ui.person.failed")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /ui\.person\.invite/ })).not.toBeInTheDocument()
  })
})
