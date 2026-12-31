import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import type { Exercise } from "@/api/exercises/catalog"
import type { Version } from "@/api/exercises/versions"

const h = vi.hoisted(() => ({ perms: new Set<string>(), push: vi.fn() }))

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ me: { ID: "editor-1" }, isLoading: false, can: (p: string) => h.perms.has(p) }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
// Plain anchor: the test has no app router to navigate with.
vi.mock("next/link", () => ({
  default: ({ href, children, onClick, ...rest }: { href: string; children: React.ReactNode; onClick?: (e: React.MouseEvent) => void }) =>
    <a href={href} {...rest} onClick={(event) => { onClick?.(event); event.preventDefault() }}>{children}</a>,
}))
vi.mock("@/components/ui/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock("@/components/exercises/TaskAccordion", () => ({ TaskAccordion: () => <p>tasks panel</p> }))
vi.mock("@/api/exercises/capabilities", () => ({ getExerciseCapabilities: vi.fn().mockResolvedValue({ Laboratories: true }) }))
vi.mock("@/api/exercises/catalog", () => ({
  createExercise: vi.fn(), getExercise: vi.fn(), updateExercise: vi.fn(), updateExerciseKeepalive: vi.fn(),
  listExerciseTags: vi.fn().mockResolvedValue([]), getExerciseUsage: vi.fn().mockResolvedValue({ Events: [] }),
  deleteExercise: vi.fn(), archiveExercise: vi.fn(), unarchiveExercise: vi.fn(),
}))
vi.mock("@/api/exercises/versions", () => ({
  EMPTY_VERSION_ID: "00000000-0000-0000-0000-000000000000",
  isStoredVersionId: (id: string) => id !== "" && id !== "00000000-0000-0000-0000-000000000000",
  getDraft: vi.fn(), getVersion: vi.fn(), saveDraft: vi.fn(), saveDraftKeepalive: vi.fn(), listVersions: vi.fn().mockResolvedValue([]),
  publishDraft: vi.fn(), createCheckpoint: vi.fn(), restoreVersion: vi.fn(),
}))

import { createExercise, getExercise } from "@/api/exercises/catalog"
import { publishDraft, saveDraft } from "@/api/exercises/versions"
import { toast } from "@/components/ui/toast"
import NewExercisePage from "./page"
import { OWNERSHIP } from "@/test/exerciseFixtures"

const created: Exercise = {
  ...OWNERSHIP,
  ID: "new-exercise", Name: "Buffer overflow", Description: "", Tags: [], DraftVersionID: null, PublishedVersionID: null,
  ArchivedAt: null, HasChanges: true, CreatedAt: "", CreatedBy: null, UpdatedAt: "2026-09-26T10:00:00Z", UpdatedBy: null,
}
const savedVersion: Version = {
  ID: "draft-1", ExerciseID: "new-exercise", Status: "draft", AdminNote: "", Label: "", CreatedAt: "", CreatedBy: null, PublishedAt: null, Resources: null, Elevation: null,
  Variants: [{ ID: "variant-1", Index: 1, Note: "", Weight: 1, LinkedTo: "", Tasks: [{ ID: "task-1", Name: "", Description: null, Difficulty: "easy", Key: "", Requires: [], Check: { Answer: { Type: "flag" as const, Values: [] } },
    Attachments: [], Placeholders: [], Hints: [] }],
    Topology: { Variables: [], Devices: [], Connections: [], VisualRender: null } }],
}
let storage: Map<string, string>

beforeEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  h.perms = new Set(["exercises.read", "exercises.write", "exercises.publish", "exercises.delete", "exercises.export"])
  storage = new Map()
  Object.defineProperty(window, "localStorage", { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)) },
    removeItem: (key: string) => { storage.delete(key) },
    clear: () => { storage.clear() },
  } })
  vi.mocked(createExercise).mockResolvedValue(created)
  vi.mocked(getExercise).mockResolvedValue(created)
  vi.mocked(saveDraft).mockResolvedValue(savedVersion)
})

describe("new exercise page", () => {
  it("starts in edit mode with creation-only actions and the frozen form", () => {
    render(<NewExercisePage />)
    expect(screen.getByRole("heading", { name: "admin.ex.create.title" })).toBeInTheDocument()
    expect(screen.queryByText(/admin\.exPage\.meta\./)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.exPage.action.history" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "admin.exPage.action.test" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "admin.exPage.action.save" })).toBeDisabled()
    expect(screen.queryByRole("button", { name: "admin.exPage.action.publish" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "admin.ex.create.cancel" })).toHaveAttribute("href", "/")
    expect(screen.queryByRole("button", { name: "admin.exPage.action.more" })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/ed.a.general.name.label/)).toBeEnabled()
    expect(screen.getByLabelText(/ed.a.general.name.label/)).toHaveFocus()
    expect(screen.getByRole("tab", { name: "ed.shell.tab.general", selected: true })).toBeInTheDocument()
  })

  it("creates the exercise from a valid name and swaps the address without reloading", async () => {
    const replaceState = vi.spyOn(window.history, "replaceState")
    render(<NewExercisePage />)
    vi.useFakeTimers()
    fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Buffer overflow" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(createExercise).toHaveBeenCalledWith({ Name: "Buffer overflow", Description: "", Tags: [] })
    expect(replaceState).toHaveBeenCalledWith(null, "", "/detail?id=new-exercise")
    expect(saveDraft).toHaveBeenCalledWith("new-exercise", expect.objectContaining({ Variants: expect.any(Array) }), "")
    expect(toast.success).toHaveBeenCalledWith("admin.exPage.toast.created")
    expect(screen.getByRole("heading", { name: "Buffer overflow" })).toBeInTheDocument()
    expect(screen.getByText("admin.exPage.save.saved")).toBeInTheDocument()
    // Once made, it saves itself like any draft: the button only leaves editing.
    expect(screen.getByRole("button", { name: "admin.exPage.action.done" })).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("button", { name:"admin.exPage.action.more" }), { key:"ArrowDown" })
    expect(screen.getByRole("menuitem", { name:"admin.exPage.action.history" })).toBeInTheDocument()
  })

  it("blocks Publish on an invalid name with the name toast, not a save failure", async () => {
    render(<NewExercisePage />)
    vi.useFakeTimers()
    const name = screen.getByLabelText(/ed.a.general.name.label/)
    fireEvent.change(name, { target: { value: "Buffer overflow" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    fireEvent.change(name, { target: { value: "Qz" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "admin.exPage.action.publish" })) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(toast.error).toHaveBeenCalledWith("admin.exPage.toast.invalidName")
    expect(toast.error).not.toHaveBeenCalledWith("admin.exPage.toast.saveFailed")
    expect(publishDraft).not.toHaveBeenCalled()
    expect(screen.getByRole("tab", { name: "ed.shell.tab.general", selected: true })).toBeInTheDocument()
    expect(document.activeElement).toBe(name)
  })

  it("keeps a too-short name in the browser only and forgets it on Cancel", async () => {
    render(<NewExercisePage />)
    vi.useFakeTimers()
    fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(createExercise).not.toHaveBeenCalled()
    expect(storage.get("cib_exercise_pending_editor-1_new")).toContain("Qz")
    fireEvent.click(screen.getByRole("link", { name: "admin.ex.create.cancel" }))
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "admin.ex.cancelNew.confirm" })) })
    expect(storage.has("cib_exercise_pending_editor-1_new")).toBe(false)
  })

  describe("browser draft", () => {
    const KEY = "cib_exercise_pending_editor-1_new"

    function leaveLink() {
      const link = document.createElement("a")
      link.href = "/somewhere"
      document.body.appendChild(link)
      return link
    }

    it("asks before leaving only while an unnamed draft has content", async () => {
      const link = leaveLink()
      render(<NewExercisePage />)
      vi.useFakeTimers()
      fireEvent.click(link)
      expect(screen.queryByText("admin.ex.leaveNew.title")).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      fireEvent.click(link)
      expect(screen.getByText("admin.ex.leaveNew.title")).toBeInTheDocument()
      expect(screen.getByText("admin.ex.leaveNew.description")).toBeInTheDocument()
      expect(createExercise).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole("button", { name: "admin.ex.leaveNew.stay" }))
      expect(screen.queryByText("admin.ex.leaveNew.title")).not.toBeInTheDocument()
      expect(storage.get(KEY)).toContain("Qz")
      link.remove()
    })

    it("Cancel asks before erasing a draft with content, and goes straight when empty", async () => {
      render(<NewExercisePage />)
      vi.useFakeTimers()
      fireEvent.click(screen.getByRole("link", { name: "admin.ex.create.cancel" }))
      expect(screen.queryByText("admin.ex.cancelNew.title")).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      fireEvent.click(screen.getByRole("link", { name: "admin.ex.create.cancel" }))
      expect(screen.getByText("admin.ex.cancelNew.title")).toBeInTheDocument()
      expect(storage.get(KEY)).toContain("Qz")
      fireEvent.click(screen.getByRole("button", { name: "confirm.cancel" }))
      expect(storage.get(KEY)).toContain("Qz")
      fireEvent.click(screen.getByRole("link", { name: "admin.ex.create.cancel" }))
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "admin.ex.cancelNew.confirm" })) })
      expect(storage.has(KEY)).toBe(false)
      expect(h.push).toHaveBeenCalledWith("/")
    })

    it("leaves and keeps the draft on confirm", async () => {
      const link = leaveLink()
      render(<NewExercisePage />)
      vi.useFakeTimers()
      fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      fireEvent.click(link)
      fireEvent.click(screen.getByRole("button", { name: "admin.ex.leaveNew.go" }))
      expect(h.push).toHaveBeenCalledWith("/somewhere")
      expect(storage.get(KEY)).toContain("Qz")
      link.remove()
    })

    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    const reloadKey = () => !fireEvent.keyDown(document.body, { key: "r", code: "KeyR", metaKey: true })

    it("asks nothing while the browser keeps the unnamed draft", async () => {
      render(<NewExercisePage />)
      vi.useFakeTimers()
      expect(unload()).toBe(false)
      fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
      await act(async () => {})
      // At once, before the buffer debounce: the check writes what waits.
      expect(unload()).toBe(false)
      expect(storage.get(KEY)).toContain("Qz")
      expect(reloadKey()).toBe(false)
      expect(screen.queryByText("admin.reload.title")).not.toBeInTheDocument()
    })

    it("asks on reload and tab close when the browser cannot keep the draft", async () => {
      const reload = vi.fn()
      vi.stubGlobal("location", { href: window.location.href, origin: window.location.origin, pathname: "/new", search: "", reload })
      window.localStorage.setItem = () => { throw new Error("quota") }
      render(<NewExercisePage />)
      vi.useFakeTimers()
      fireEvent.change(screen.getByLabelText(/ed.a.general.name.label/), { target: { value: "Qz" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(unload()).toBe(true)
      await act(async () => { expect(reloadKey()).toBe(true) })
      expect(screen.getByText("admin.reload.title")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "confirm.cancel" })).toHaveFocus()
      fireEvent.click(screen.getByRole("button", { name: "confirm.cancel" }))
      expect(reload).not.toHaveBeenCalled()
      await act(async () => { reloadKey() })
      fireEvent.click(screen.getByRole("button", { name: "admin.reload.confirm" }))
      expect(reload).toHaveBeenCalledOnce()
      // The confirmed reload is not asked about a second time by the browser.
      expect(unload()).toBe(false)
      vi.unstubAllGlobals()
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    })

    it("asks to continue or start new when a draft exists; continue keeps it", async () => {
      storage.set(KEY, JSON.stringify({ version: 2, identity: { Name: "Qz", Description: "", Tags: [] }, draft: { AdminNote: "", Variants: [{ ID: "", Index: 1, Note: "", LinkedTo: "", Tasks: [], Topology: { Devices: [], Connections: [] } }] }, updatedAt: Date.now() }))
      render(<NewExercisePage />)
      expect(await screen.findByText("admin.ex.localDraft.confirmTitle")).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "admin.ex.localDraft.resume" }))
      expect(await screen.findByDisplayValue("Qz")).toBeInTheDocument()
      expect(toast.success).toHaveBeenCalledWith("admin.ex.create.draftRestored")
    })

    it("start new clears the buffer and opens an empty form", async () => {
      storage.set(KEY, JSON.stringify({ version: 2, identity: { Name: "Qz", Description: "", Tags: [] }, draft: { AdminNote: "", Variants: [{ ID: "", Index: 1, Note: "", LinkedTo: "", Tasks: [], Topology: { Devices: [], Connections: [] } }] }, updatedAt: Date.now() }))
      render(<NewExercisePage />)
      fireEvent.click(await screen.findByRole("button", { name: "admin.ex.localDraft.startNew" }))
      expect(await screen.findByLabelText(/ed.a.general.name.label/)).toHaveValue("")
      expect(storage.has(KEY)).toBe(false)
    })

    it("drops the browser draft once the task is created on the server", async () => {
      render(<NewExercisePage />)
      vi.useFakeTimers()
      const name = screen.getByLabelText(/ed.a.general.name.label/)
      fireEvent.change(name, { target: { value: "Qz" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(storage.has(KEY)).toBe(true)
      fireEvent.change(name, { target: { value: "Buffer overflow" } })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(createExercise).toHaveBeenCalled()
      expect(storage.has(KEY)).toBe(false)
    })
  })

  it("refuses without exercises.write", () => {
    h.perms = new Set(["exercises.read"])
    render(<NewExercisePage />)
    expect(screen.getByRole("status")).toHaveTextContent("admin.ex.create.forbidden")
  })
})
