import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key} ${JSON.stringify(vars)}` : key }))
vi.mock("@/components/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@ui/people/lookup", async (original) => ({ ...await original<typeof import("@ui/people/lookup")>(), lookupPeople: vi.fn() }))
vi.mock("@/api/exercises/grants", async (orig) => ({
  ...(await orig<typeof import("@/api/exercises/grants")>()),
  listModuleGrants: vi.fn(), giveModuleAccess: vi.fn(), changeModuleRole: vi.fn(), changeModuleShare: vi.fn(), takeModuleAccess: vi.fn(), setModuleAuthor: vi.fn(),
  listGroupOptions: vi.fn().mockRejectedValue(new Error("forbidden")),
}))

import { ApiError } from "@/api/client"
import { lookupPeople } from "@ui/people/lookup"
import { toast } from "@/components/ui/toast"
import { changeModuleRole, changeModuleShare, giveModuleAccess, listGroupOptions, listModuleGrants, setModuleAuthor, takeModuleAccess, type ModuleGrant } from "@/api/exercises/grants"
import { ModuleAccessDialog, type AccessAbilities } from "./ModuleAccessDialog"

const grant = (ID: string, SubjectID: string, Role: string, extra: Partial<ModuleGrant> = {}): ModuleGrant =>
  ({ ID, SubjectType: "user", SubjectID, SubjectName: SubjectID, SubjectEmail: `${SubjectID}@example.test`, Role, ExpiresAt: null, AttachedEvents: 0,
    GrantedByName: "", MayShare: false, CanChange: Role !== "module_owner" && Role !== "module_export", CanRemove: Role !== "module_owner", CanShare: Role === "catalog_editor", ...extra })
const LIST = [grant("g0", "author", "module_owner"), grant("g1", "olena", "module_uses", { AttachedEvents: 3 }), grant("g2", "andrii", "module_export")]
const AUTHOR: AccessAbilities = { add: true, share: true, handOver: true, nameAuthor: false, until: null }
const READER: AccessAbilities = { add: false, share: false, handOver: false, nameAuthor: false, until: null }
const readOnly = (row: ModuleGrant): ModuleGrant => ({ ...row, CanChange: false, CanRemove: false, CanShare: false })
const onClose = vi.fn()
const onHandedOver = vi.fn()
const open = (abilities: AccessAbilities = AUTHOR) => render(<ModuleAccessDialog moduleId="m1" abilities={abilities} onClose={onClose} onAuthorChanged={vi.fn()} onHandedOver={onHandedOver} />)
const choose = async (trigger: string, option: RegExp) => {
  fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "ArrowDown" })
  fireEvent.click(await screen.findByRole("menuitemradio", { name: option }))
}
const addressRefused = () => new ApiError(404, { Status: { Code: 34218 } }, undefined, undefined, 34218)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listModuleGrants).mockResolvedValue(LIST)
  vi.mocked(listGroupOptions).mockRejectedValue(new Error("forbidden"))
  vi.mocked(lookupPeople).mockResolvedValue([])
})

describe("module access: the author", () => {
  it("gives access by address and says a refused address at the field", async () => {
    vi.mocked(giveModuleAccess).mockRejectedValueOnce(addressRefused()).mockResolvedValue(undefined)
    open()
    const email = await screen.findByRole("textbox", { name: "exercises.grants.email" })
    fireEvent.change(email, { target: { value: "nobody@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.add" }))
    expect(await screen.findByText("exercises.grants.noAccount")).toBeInTheDocument()
    expect(email).toHaveAttribute("aria-invalid", "true")
    expect(email).toHaveValue("nobody@example.test")
    fireEvent.change(email, { target: { value: "iryna@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.add" }))
    await waitFor(() => expect(giveModuleAccess).toHaveBeenLastCalledWith("m1", { SubjectType: "user", Email: "iryna@example.test", Role: "module_uses", ExpiresAt: null }))
    // After a success the field starts over (it is a new one).
    await waitFor(() => expect(screen.getByRole("textbox", { name: "exercises.grants.email" })).toHaveValue(""))
    // Without the right to see groups there is no choice of a group.
    expect(screen.queryByRole("radiogroup")).toBeNull()
  })

  it("gives access to a person chosen from the search by the account", async () => {
    vi.mocked(lookupPeople).mockResolvedValue([{ ID: "u7", FirstName: "Iryna", LastName: "K", EmailHint: "i***@example.test" }])
    vi.mocked(giveModuleAccess).mockResolvedValue(undefined)
    open()
    fireEvent.change(await screen.findByRole("textbox", { name: "exercises.grants.email" }), { target: { value: "Iry" } })
    fireEvent.click(await screen.findByRole("button", { name: /Iryna K/ }))
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.add" }))
    await waitFor(() => expect(giveModuleAccess).toHaveBeenCalledWith("m1", { SubjectType: "user", SubjectID: "u7", Role: "module_uses", ExpiresAt: null }))
  })

  it("hands the module over to a person chosen from the search", async () => {
    vi.mocked(lookupPeople).mockResolvedValue([{ ID: "u7", FirstName: "Iryna", LastName: "K", EmailHint: "i***@example.test" }])
    vi.mocked(setModuleAuthor).mockResolvedValue(undefined)
    open()
    fireEvent.click(await screen.findByRole("button", { name: "exercises.grants.handOver" }))
    const dialog = await screen.findByRole("dialog", { name: "exercises.grants.handOverTitle" })
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Iry" } })
    // the results lie over the dialog, outside its box
    fireEvent.click(await screen.findByRole("button", { name: /Iryna K/ }))
    fireEvent.click(within(dialog).getByRole("button", { name: "exercises.grants.handOver" }))
    await waitFor(() => expect(setModuleAuthor).toHaveBeenCalledWith("m1", { UserID: "u7" }))
    expect(toast.success).toHaveBeenCalledWith('exercises.grants.handedOver {"email":"Iryna K"}')
  })

  it("finds a group by its name, among those the person was given", async () => {
    vi.mocked(listGroupOptions).mockResolvedValue([{ ID: "gr1", Name: "Teachers" }, { ID: "gr2", Name: "Students" }])
    vi.mocked(giveModuleAccess).mockResolvedValue(undefined)
    open()
    fireEvent.click(await screen.findByRole("radio", { name: "exercises.grants.group" }))
    const field = screen.getByRole("textbox", { name: "exercises.grants.group" })
    fireEvent.change(field, { target: { value: "zz" } })
    expect(await screen.findByText("exercises.grants.groupNone")).toBeInTheDocument()
    fireEvent.change(field, { target: { value: "tea" } })
    fireEvent.click(await screen.findByRole("button", { name: /Teachers/ }))
    expect(screen.queryByRole("button", { name: /Students/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.add" }))
    await waitFor(() => expect(giveModuleAccess).toHaveBeenCalledWith("m1", { SubjectType: "group", SubjectID: "gr1", Role: "module_uses", ExpiresAt: null }))
    expect(lookupPeople).not.toHaveBeenCalled()
  })

  it("hands over as a step of the same dialog: no dialog over it, Esc goes back", async () => {
    open()
    fireEvent.click(await screen.findByRole("button", { name: "exercises.grants.handOver" }))
    const step = await screen.findByRole("dialog", { name: "exercises.grants.handOverTitle" })
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(within(step).getByRole("textbox")).toHaveFocus()
    expect(within(step).queryByRole("button", { name: /removeOf/ })).toBeNull()
    fireEvent.keyDown(within(step).getByRole("textbox"), { key: "Escape" })
    expect(await screen.findByRole("dialog", { name: "exercises.grants.title" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "exercises.grants.handOver" })).toHaveFocus()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("asks about removing as a step of the same dialog, starting on «Cancel»", async () => {
    vi.mocked(takeModuleAccess).mockRejectedValueOnce(new Error("no"))
    open()
    const cross = await screen.findByRole("button", { name: 'exercises.grants.removeOf {"name":"olena"}' })
    fireEvent.click(cross)
    const step = await screen.findByRole("dialog", { name: "exercises.grants.removeTitle" })
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    const cancel = within(step).getByRole("button", { name: "exercises.grants.cancel" })
    expect(cancel).toHaveFocus()
    // a refusal stays in the step
    fireEvent.click(within(step).getByRole("button", { name: "exercises.grants.remove" }))
    expect(await within(step).findByRole("alert")).toBeInTheDocument()
    fireEvent.keyDown(cancel, { key: "Escape" })
    expect(await screen.findByRole("dialog", { name: "exercises.grants.title" })).toBeInTheDocument()
    expect(cross).toHaveFocus()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("offers a group to somebody who sees the groups", async () => {
    vi.mocked(listGroupOptions).mockResolvedValue([{ ID: "gr1", Name: "Teachers" }])
    open()
    expect(await screen.findByRole("radio", { name: "exercises.grants.group" })).toBeInTheDocument()
  })

  it("changes a role on «Save» only and takes back with the id the change left", async () => {
    vi.mocked(changeModuleRole).mockResolvedValue("g1-new")
    vi.mocked(takeModuleAccess).mockResolvedValue(undefined)
    open()
    await screen.findByText("olena")
    await choose('exercises.grants.roleOf {"name":"olena"}', /exercises\.grants\.level\.catalog_reader/)
    expect(changeModuleRole).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.save" }))
    await waitFor(() => expect(changeModuleRole).toHaveBeenCalledWith("m1", "g1", "catalog_reader"))
    await waitFor(() => expect(screen.queryByRole("button", { name: "exercises.grants.save" })).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: 'exercises.grants.removeOf {"name":"olena"}' }))
    const confirm = await screen.findByRole("dialog", { name: "exercises.grants.removeTitle" })
    expect(confirm).toHaveTextContent('exercises.grants.stays {"count":3}')
    fireEvent.click(within(confirm).getByRole("button", { name: "exercises.grants.remove" }))
    await waitFor(() => expect(takeModuleAccess).toHaveBeenCalledWith("m1", "g1-new"))
    await waitFor(() => expect(screen.queryByText("olena")).toBeNull())
  })

  it("only names a role the dialog does not give, and can take it back", async () => {
    open()
    await screen.findByText("andrii")
    expect(screen.getByText("exercises.grants.level.module_export")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: 'exercises.grants.roleOf {"name":"andrii"}' })).toBeNull()
    expect(screen.getByRole("button", { name: 'exercises.grants.removeOf {"name":"andrii"}' })).toBeInTheDocument()
  })

  it("hands the module over", async () => {
    vi.mocked(setModuleAuthor).mockResolvedValue(undefined)
    open()
    fireEvent.click(await screen.findByRole("button", { name: "exercises.grants.handOver" }))
    const dialog = await screen.findByRole("dialog", { name: "exercises.grants.handOverTitle" })
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "next@example.test" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "exercises.grants.handOver" }))
    await waitFor(() => expect(setModuleAuthor).toHaveBeenCalledWith("m1", { Email: "next@example.test" }))
    // Both dialogs close with a word on who the author is; the list, no longer theirs to read, is not read again.
    await waitFor(() => expect(onHandedOver).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith('exercises.grants.handedOver {"email":"next@example.test"}')
    expect(listModuleGrants).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe("module access: who may give access", () => {
  it("switches it beside an editor at once, and puts it back when refused", async () => {
    vi.mocked(listModuleGrants).mockResolvedValue([LIST[0], grant("g3", "iryna", "catalog_editor", { GrantedByName: "olena" })])
    vi.mocked(changeModuleShare).mockRejectedValueOnce(new Error("no"))
    open()
    const name = 'exercises.grants.shareOf {"name":"iryna"}'
    const toggle = await screen.findByRole("switch", { name })
    expect(screen.getByText(/exercises\.grants\.by \{"name":"olena"\}/)).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(toggle).toBeChecked()
    await waitFor(() => expect(changeModuleShare).toHaveBeenCalledWith("m1", "g3", true))
    await waitFor(() => expect(screen.getByRole("switch", { name })).not.toBeChecked())
  })

  it("gives no longer than their own access, and cannot give the switch", async () => {
    open({ ...READER, add: true, until: "2027-03-01T10:00:00Z" })
    const email = await screen.findByRole("textbox", { name: "exercises.grants.email" })
    fireEvent.change(email, { target: { value: "iryna@example.test" } })
    // an end has to be chosen first
    expect(screen.getByRole("button", { name: "exercises.grants.add" })).toBeDisabled()
    expect(screen.getByText(/exercises\.grants\.notLonger/)).toBeInTheDocument()
    expect(screen.queryByRole("switch")).toBeNull()
    expect(screen.queryByRole("button", { name: "exercises.grants.handOver" })).toBeNull()
  })
})

describe("module access: read only", () => {
  it("reads the list and changes nothing", async () => {
    vi.mocked(listModuleGrants).mockResolvedValue(LIST.map(readOnly))
    open(READER)
    await screen.findByText("olena")
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.queryByRole("button", { name: /removeOf|roleOf|handOver/ })).toBeNull()
  })

  it("names an author for a module left without one", async () => {
    vi.mocked(listModuleGrants).mockResolvedValue([readOnly(LIST[1])])
    vi.mocked(setModuleAuthor).mockResolvedValue(undefined)
    open({ ...READER, nameAuthor: true })
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "next@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.nameAuthor" }))
    await waitFor(() => expect(setModuleAuthor).toHaveBeenCalledWith("m1", { Email: "next@example.test" }))
  })
})
