import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key}${JSON.stringify(vars)}` : key }))
vi.mock("@/api/exercises/grants", () => ({ listModuleGrants: vi.fn(), OWNER_ROLE: "module_owner" }))
// The card holds the row of «all events»: without this its read stays on the network and fails after the test is over.
vi.mock("@/api/exercises/proposals", () => ({ getSharing: vi.fn().mockResolvedValue(null), proposeExercise: vi.fn(), withdrawProposal: vi.fn(), takeBackFromAllEvents: vi.fn() }))

import { listModuleGrants, type ModuleGrant } from "@/api/exercises/grants"
import { AccessCard } from "./AccessCard"

const grant = (ID: string, name: string, Role: string): ModuleGrant => ({ ID, SubjectType: "user", SubjectID: ID, SubjectName: name, SubjectEmail: "", Role, ExpiresAt: null, AttachedEvents: 0, GrantedByName: "", MayShare: false, CanChange: false, CanRemove: false, CanShare: false })

describe("the access card of a module", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it("lists the author first, the first people with their roles and how many more there are", async () => {
    vi.mocked(listModuleGrants).mockResolvedValue(["Ira", "Oleh", "Nina", "Taras", "Yulia"].map((name, i) => grant(`g${i}`, name, "module_uses")))
    const onManage = vi.fn()
    render(<AccessCard moduleId="m1" version={0} author="Author A" onManage={onManage} />)
    const rows = await screen.findAllByRole("listitem")
    expect(rows.map((row) => row.textContent)).toEqual(["Author Aexercises.grants.author", "Iraexercises.grants.level.module_uses", "Olehexercises.grants.level.module_uses", "Ninaexercises.grants.level.module_uses", 'exercises.grants.more{"count":2}'])
    fireEvent.click(screen.getByRole("button", { name: "exercises.grants.manage" }))
    expect(onManage).toHaveBeenCalled()
  })

  it("is read only without the right to give access: the whole list and no button, but naming a missing author", async () => {
    vi.mocked(listModuleGrants).mockResolvedValue(["Ira", "Oleh", "Nina", "Taras", "Yulia"].map((name, i) => grant(`g${i}`, name, "module_uses")))
    const { rerender } = render(<AccessCard moduleId="m1" version={0} author="Author A" manage={false} sharing={false} onManage={() => {}} />)
    expect(await screen.findAllByRole("listitem")).toHaveLength(6)
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.getByText("exercises.grants.closed")).toBeInTheDocument()
    rerender(<AccessCard moduleId="m1" version={0} manage={false} nameAuthor sharing={false} onManage={() => {}} />)
    expect(screen.getByRole("button", { name: "exercises.grants.nameAuthor" })).toBeInTheDocument()
  })

  it("asks nothing for a new module or while a second factor is waited for", () => {
    render(<AccessCard moduleId={null} version={0} onManage={() => {}} />)
    expect(screen.getByText("exercises.grants.afterSave")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
    cleanup()
    render(<AccessCard moduleId="m1" version={0} locked onManage={() => {}} />)
    expect(screen.getByRole("button", { name: "exercises.grants.manage" })).toBeInTheDocument()
    expect(listModuleGrants).not.toHaveBeenCalled()
  })
})
