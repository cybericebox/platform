import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), participations: [] as unknown[], patch: vi.fn(), del: vi.fn(), push: vi.fn(), canWrite: true, permissions: ["*"], role: "super_admin" }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("id=user-1"), useRouter: () => ({ push: mocks.push }) }))
vi.mock("@/api/client", async (original) => ({ ...await original<typeof import("@/api/client")>(), apiGet: mocks.get, apiPost: mocks.post, apiPatch: mocks.patch, apiDelete: mocks.del, mediaUrl: (src: string) => src }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({
  can: (permission: string) => mocks.canWrite || permission === "users.read",
  permissions: mocks.permissions, me: { ID: "admin-1" }, role: mocks.role,
}) }))

import { ApiError } from "@/api/client"
import Page from "./page"

const user = {
  ID: "user-1", FirstName: "Олена", LastName: "Коваль", Email: "olena@example.test",
  Role: "user", Status: "active", EmailConfirmed: true, Picture: "",
  SignInMethods: ["email"], LastSeen: "", CreatedAt: "2026-09-01T00:00:00Z",
}

// The rare actions of the account stand in the page's «⋯»; the menu stays open after this.
// The page reads the events of the person beside the person, so only the account itself is replaced.
const serveUser = (value: unknown) => mocks.get.mockImplementation((path: string) => Promise.resolve(path.endsWith("/participations") ? mocks.participations : value))

const openMenu = async () => {
  if (!screen.queryByRole("menu")) fireEvent.keyDown(await screen.findByRole("button", { name: "ui.pageMenu" }), { key: "ArrowDown" })
  return screen.findByRole("menu")
}
const item = (name: string) => screen.queryByRole("menuitem", { name })
const choose = async (name: string) => { await openMenu(); fireEvent.click(screen.getByRole("menuitem", { name })) }

describe("admin user detail", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/")
    window.localStorage.clear()
    vi.clearAllMocks()
    mocks.get.mockReset()
    mocks.patch.mockReset()
    mocks.del.mockReset()
    mocks.canWrite = true
    mocks.permissions = ["*"]
    mocks.role = "super_admin"
    mocks.participations = []
    mocks.post.mockReset()
    mocks.post.mockResolvedValue(undefined)
    mocks.get.mockImplementation((path: string) => Promise.resolve(path.endsWith("/participations") ? mocks.participations : user))
    mocks.patch.mockResolvedValue(undefined)
    mocks.del.mockResolvedValue(undefined)
  })

  it("blocks the account only after a danger confirmation", async () => {
    render(<Page />)
    expect(await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })).toBeInTheDocument()
    expect(screen.getByText("olena@example.test")).toBeInTheDocument()
    await choose("admin.userDetail.block")
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("admin.userDetail.blockConfirm.title")).toBeInTheDocument()
    expect(mocks.patch).not.toHaveBeenCalled()
    expect(within(dialog).getByRole("button", { name: "admin.userDetail.block" })).toHaveClass("ib-btn--danger-solid")
    fireEvent.click(within(dialog).getByRole("button", { name: "admin.userDetail.block" }))
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith("/api/users/user-1/status", { Status: "blocked" }))
    expect(await screen.findByRole("button", { name: "admin.userDetail.unblock" })).toBeInTheDocument()
  })

  it("does not block when the confirmation is cancelled", async () => {
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.block")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "admin.userDetail.cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(mocks.patch).not.toHaveBeenCalled()
    await openMenu()
    expect(item("admin.userDetail.block")).toBeInTheDocument()
  })

  it("shows a read-only profile without mutation permissions", async () => {
    mocks.canWrite = false
    render(<Page />)
    expect(await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })).toBeInTheDocument()
    await openMenu()
    expect(item("admin.userDetail.block")).not.toBeInTheDocument()
    expect(item("admin.userDetail.delete")).not.toBeInTheDocument()
  })

  it("shows a retry for a temporary detail request failure", async () => {
    mocks.get.mockRejectedValueOnce(new Error("offline"))
    render(<Page />)
    expect(await screen.findByText("admin.userDetail.loadError")).toBeInTheDocument()
    expect(screen.queryByText("admin.userDetail.notFound")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "error.load.retry" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })).toBeInTheDocument()
  })

  it("does not offer a blocked-status action for an incomplete account", async () => {
    serveUser({ ...user, Status: "incomplete" })
    render(<Page />)
    expect(await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })).toBeInTheDocument()
    await openMenu()
    expect(item("admin.userDetail.block")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.userDetail.unblock", hidden: true })).not.toBeInTheDocument()
  })

  it("reports a failed deletion inside the dialog and keeps it open", async () => {
    mocks.del.mockRejectedValueOnce(new Error("delete failed"))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.delete")
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "admin.userDetail.deleteConfirm" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("error.generic")
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it("says in the dialog why the owner of an event is not deleted and what to do", async () => {
    mocks.del.mockRejectedValueOnce(new ApiError(409, { Status: { Code: 74116, Context: { events: "Spring CTF" } } }, undefined, undefined, 74116))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.delete")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "admin.userDetail.deleteConfirm" }))
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Ця людина власник заходів: Spring CTF. Спершу призначте іншого власника.")
  })

  it("shows the server's reason for a refused block", async () => {
    mocks.patch.mockRejectedValueOnce(new ApiError(409, { Status: { Code: 74116, Context: { events: "Spring CTF" } } }, undefined, undefined, 74116))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.block")
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "admin.userDetail.block" }))
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Spring CTF")
  })

  it("names the running block in the dialog and keeps an error inside it", async () => {
    let fail: (error: Error) => void = () => {}
    mocks.patch.mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject }))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.block")
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "admin.userDetail.block" }))
    expect(await within(dialog).findByRole("button", { name: "busy.blocking" })).toBeDisabled()
    fail(new Error("nope"))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("admin.userDetail.actionError")
    expect(screen.queryByRole("button", { name: "admin.userDetail.unblock", hidden: true })).not.toBeInTheDocument()
  })

  it("deletes the account only after confirmation and returns to users", async () => {
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.delete")
    expect(mocks.del).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "admin.userDetail.deleteConfirm" }))
    await waitFor(() => expect(mocks.del).toHaveBeenCalledWith("/api/users/user-1"))
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/users"))
  })

  it("raises a role only after a primary confirmation, then shows the new role", async () => {
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    fireEvent.keyDown(screen.getByRole("button", { name: "admin.userDetail.changeRole" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "role.admin_viewer" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("admin.userDetail.roleConfirm.raiseTitle")).toBeInTheDocument()
    expect(mocks.patch).not.toHaveBeenCalled()
    const confirm = within(dialog).getByRole("button", { name: "admin.userDetail.roleConfirm.confirm" })
    expect(confirm).toHaveClass("ib-btn--primary")
    fireEvent.click(confirm)
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith("/api/users/user-1/role", { Role: "admin_viewer" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "admin.userDetail.changeRole" })).toHaveTextContent("role.admin_viewer"))
  })

  // Only a higher role manages a role: an admin manages regular users only, never an admin, viewer or super admin.
  for (const target of ["super_admin", "admin", "admin_viewer"]) {
    it(`hides every account action on a ${target} from an ordinary administrator`, async () => {
      mocks.permissions = ["users"]
      mocks.role = "admin"
      serveUser({ ...user, Role: target })
      render(<Page />)
      expect(await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "admin.userDetail.changeRole" })).not.toBeInTheDocument()
      await openMenu()
      expect(item("admin.userDetail.block")).not.toBeInTheDocument()
      expect(item("admin.userDetail.delete")).not.toBeInTheDocument()
      expect(screen.getByText("admin.userDetail.protectedAccount")).toBeInTheDocument()
    })
  }

  it("lets an ordinary administrator manage a regular user", async () => {
    mocks.permissions = ["users"]
    mocks.role = "admin"
    render(<Page />)
    await openMenu()
    expect(item("admin.userDetail.block")).toBeInTheDocument()
    expect(item("admin.userDetail.delete")).toBeInTheDocument()
    expect(screen.queryByText("admin.userDetail.protectedAccount")).not.toBeInTheDocument()
  })

  it("unblocks optimistically without a confirmation and keeps other controls enabled while the save is pending", async () => {
    let finish: () => void = () => {}
    serveUser({ ...user, Status: "blocked" })
    mocks.patch.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    fireEvent.click(screen.getByRole("button", { name: "admin.userDetail.unblock" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.userDetail.unblock" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "admin.userDetail.changeRole" })).toBeEnabled()
    expect(screen.queryByText("admin.loading")).not.toBeInTheDocument()
    await openMenu()
    expect(item("admin.userDetail.block")).not.toHaveAttribute("aria-disabled")
    expect(item("admin.userDetail.delete")).not.toHaveAttribute("aria-disabled")
    finish()
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1))
  })

  it("keeps the old role and shows the error in the dialog when the role change fails, without a loader", async () => {
    mocks.patch.mockRejectedValueOnce(new Error("nope"))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    fireEvent.keyDown(screen.getByRole("button", { name: "admin.userDetail.changeRole" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "role.admin_viewer" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "admin.userDetail.roleConfirm.confirm" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("admin.userDetail.actionError")
    expect(screen.getByRole("button", { name: "admin.userDetail.changeRole", hidden: true })).toHaveTextContent("role.user")
    expect(screen.queryByText("admin.loading")).not.toBeInTheDocument()
  })

  it("lowers a role through a danger confirmation", async () => {
    serveUser({ ...user, Role: "admin_viewer" })
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    fireEvent.keyDown(screen.getByRole("button", { name: "admin.userDetail.changeRole" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "role.user" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText("admin.userDetail.roleConfirm.lowerTitle")).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "admin.userDetail.roleConfirm.confirm" })).toHaveClass("ib-btn--danger-solid")
  })

  it("lists the person's events with team and event role, and links to the audit log filtered by them", async () => {
    mocks.participations = [{ EventID: "ev-1", EventName: "KhCTF", EventTag: "khctf", TeamID: "t-1", TeamName: "Лисиці", Role: "captain" }]
    render(<Page />)
    const link = await screen.findByRole("link", { name: "KhCTF" })
    expect(link).toHaveAttribute("href", "/events/detail?id=ev-1")
    expect(within(link.closest("tr")!).getByText("Лисиці")).toBeInTheDocument()
    expect(within(link.closest("tr")!).getByText("admin.userDetail.participationRole.captain")).toBeInTheDocument()
    await choose("admin.userDetail.auditLink")
    expect(mocks.push).toHaveBeenCalledWith("/logs/audit?f.actor=in:user-1")
  })

  it("is one page: the facts and under them the events, with no tabs", async () => {
    render(<Page />)
    expect(await screen.findByRole("heading", { level: 2, name: "admin.userDetail.participations" })).toBeInTheDocument()
    expect(screen.getByText("admin.userDetail.signInMethods")).toBeInTheDocument()
    expect(screen.queryByRole("tab")).not.toBeInTheDocument()
  })

  it("says so when the person takes part in no event", async () => {
    render(<Page />)
    expect(await screen.findByText("admin.userDetail.participationsEmpty")).toBeInTheDocument()
  })

  it("ends all sessions only after a danger confirmation", async () => {
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.endSessions")
    expect(mocks.post).not.toHaveBeenCalled()
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("button", { name: "admin.userDetail.endSessionsConfirm.confirm" })).toHaveClass("ib-btn--danger-solid")
    fireEvent.click(within(dialog).getByRole("button", { name: "admin.userDetail.endSessionsConfirm.confirm" }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("/api/users/user-1/sessions/end", {}))
  })

  it("resends the invitation of an incomplete sign-up", async () => {
    mocks.get.mockImplementation((path: string) => Promise.resolve(path.endsWith("/participations") ? [] : { ...user, Status: "incomplete" }))
    render(<Page />)
    await screen.findByRole("heading", { level: 1, name: "Олена Коваль" })
    await choose("admin.userDetail.resendInvitation")
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("/api/users/user-1/invitation/resend", {}))
  })
})
