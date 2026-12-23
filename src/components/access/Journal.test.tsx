import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { Journal } from "./Journal"

const api = vi.hoisted(() => ({
  listJournal: vi.fn(async () => ({ More: false, Entries: [{ ID: 2, At: "2026-12-22T09:41:00Z", ActorID: "a", ActorName: "Олена Коваль", Action: "role.delete", Scope: "platform",
    EventID: null, ModuleID: null, ObjectName: "", SubjectType: "user", SubjectID: null, SubjectName: "", GroupID: null, GroupName: "", AddedRights: null, RemovedRights: ["users.view"], Role: "r-42", RoleName: "", Reason: "" }, { ID: 1, At: "2026-12-21T09:41:00Z", ActorID: "a", ActorName: "Олена Коваль", Action: "member.add", Scope: "group",
    EventID: null, ModuleID: null, ObjectName: "", SubjectType: "user", SubjectID: "s", SubjectName: "Андрій Шевчук", GroupID: "g1", GroupName: "Викладачі", AddedRights: null, RemovedRights: null, Role: "", RoleName: "", Reason: "" }] })),
}))
vi.mock("@/api/access", () => api)
vi.mock("@/lib/access", () => ({ useAccess: () => ({ has: () => true, roles: [] }) }))
vi.mock("@/components/audit/AuditUserFilter", () => ({ AuditUserFilter: () => null }))

describe("access journal", () => {
  afterEach(cleanup)
  it("names the group a person was added to", async () => {
    render(<Journal />)
    expect(await screen.findByRole("link", { name: "Викладачі" })).toHaveAttribute("href", "/access/groups/detail?id=g1")
    expect(screen.getByText("Додано до групи")).toBeInTheDocument()
    expect(screen.getByText("Видалено роль")).toBeInTheDocument()
    expect(screen.getByText("Видалена роль")).toBeInTheDocument()
    expect(screen.getByText("−1")).toBeInTheDocument()
  })
})
