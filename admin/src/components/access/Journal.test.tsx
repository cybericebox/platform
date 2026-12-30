import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Journal } from "./Journal"

const api = vi.hoisted(() => ({
  listJournal: vi.fn(async () => ({ More: false, Entries: [{ ID: 2, At: "2026-12-22T09:41:00Z", ActorID: "a", ActorName: "Олена Коваль", Action: "role.delete", Scope: "platform",
    EventID: null, ModuleID: null, ObjectName: "", SubjectType: "user", SubjectID: null, SubjectName: "", GroupID: null, GroupName: "", AddedRights: null, RemovedRights: ["users.view"], Role: "r-42", RoleName: "", Reason: "" }, { ID: 1, At: "2026-12-21T09:41:00Z", ActorID: "a", ActorName: "Олена Коваль", Action: "member.add", Scope: "group",
    EventID: null, ModuleID: null, ObjectName: "", SubjectType: "user", SubjectID: "s", SubjectName: "Андрій Шевчук", GroupID: "g1", GroupName: "Викладачі", AddedRights: null, RemovedRights: null, Role: "", RoleName: "", Reason: "" }] })),
}))
vi.mock("@/api/access", () => api)
vi.mock("@/lib/pageCache", async () => { const { useState } = await import("react"); return { useCachedState: (_key: string, value: unknown) => useState(value) } })
vi.mock("@/lib/access", () => ({ useAccess: () => ({ has: () => true, roles: [] }) }))
vi.mock("@/components/audit/AuditUserFilter", () => ({ AuditUserFilter: () => null }))

describe("access journal", () => {
  afterEach(cleanup)
  it("says who changed it when nobody did, what is gone and who is only invited", async () => {
    api.listJournal.mockResolvedValueOnce({ More: false, Entries: [{ ID: 3, At: "2026-12-23T09:41:00Z", ActorID: null, ActorName: "", Action: "invite", Scope: "event",
      EventID: "99999999-0000-4000-8000-000000000000", ModuleID: null, ObjectName: "", SubjectType: "invitation", SubjectID: "a5694b69-0000-4000-8000-000000000000", SubjectName: "",
      GroupID: null, GroupName: "", AddedRights: null, RemovedRights: null, Role: "event_observer", RoleName: "Observer", Reason: "" }] as never })
    render(<Journal />)
    expect(await screen.findByText("Система")).toBeInTheDocument()
    expect(screen.getByText("Видалений захід")).toBeInTheDocument()
    expect(screen.getByText("Запрошення")).toBeInTheDocument()
    expect(screen.queryByText(/a5694b69|99999999/)).not.toBeInTheDocument()
  })

  it("shows the address of an invitation and what the server says is gone", async () => {
    api.listJournal.mockResolvedValueOnce({ More: false, Entries: [{ ID: 4, At: "2026-12-23T09:41:00Z", ActorID: null, ActorName: "", Action: "invite", Scope: "module",
      EventID: null, ModuleID: "99999999-0000-4000-8000-000000000000", ObjectName: "", ObjectDeleted: true, SubjectType: "invitation", SubjectID: "a5694b69-0000-4000-8000-000000000000", SubjectName: "",
      SubjectEmail: "invited@example.com", GroupID: null, GroupName: "", AddedRights: null, RemovedRights: null, Role: "event_observer", RoleName: "Observer", Reason: "" }] as never })
    render(<Journal />)
    expect(await screen.findByText("invited@example.com")).toBeInTheDocument()
    expect(screen.getByText("Видалене завдання")).toBeInTheDocument()
    expect(screen.queryByText("Запрошення")).not.toBeInTheDocument()
  })

  it("names the group a person was added to", async () => {
    render(<Journal />)
    expect(await screen.findByRole("link", { name: "Викладачі" })).toHaveAttribute("href", "/access/groups/detail?id=g1")
    expect(screen.getByText("Додано до групи")).toBeInTheDocument()
    expect(screen.getByText("Видалено роль")).toBeInTheDocument()
    expect(screen.getByText("Видалена роль")).toBeInTheDocument()
    expect(screen.getByText("−1")).toBeInTheDocument()
  })

  it("pages by the standard foot: the next page starts before the last entry shown", async () => {
    window.history.replaceState(null, "", "/access/journal")
    const entry = (ID: number) => ({ ID, At: "2026-12-22T09:41:00Z", ActorID: "a", ActorName: `Людина ${ID}`, Action: "member.add", Scope: "group", EventID: null, ModuleID: null, ObjectName: "", SubjectType: "user", SubjectID: "s", SubjectName: "Андрій", GroupID: "g1", GroupName: "Викладачі", AddedRights: null, RemovedRights: null, Role: "", RoleName: "", Reason: "" })
    api.listJournal.mockImplementation((async (filter: { before?: number }) => filter.before ? { More: false, Entries: [entry(1)] } : { More: true, Entries: [entry(2)] }) as never)
    render(<Journal />)
    expect(await screen.findByText("Людина 2")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Далі" }))
    expect(await screen.findByText("Людина 1")).toBeInTheDocument()
    expect(api.listJournal).toHaveBeenCalledWith(expect.objectContaining({ before: 2, pageSize: 50 }))
    expect(screen.getByRole("button", { name: "Далі" })).toBeDisabled()
    window.history.replaceState(null, "", "/")
  })
})
