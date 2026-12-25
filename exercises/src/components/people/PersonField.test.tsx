import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: { email?: string }) => vars?.email ? `${key}: ${vars.email}` : key }))
vi.mock("@/api/people", () => ({ lookupPeople: vi.fn() }))

import { lookupPeople } from "@/api/people"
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
