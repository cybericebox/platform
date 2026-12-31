import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { OPEN_PAGES, PAGE_GATES, gateOf } from "@/lib/pageGates"
import { needSecondFactor, openSecurity } from "@/lib/secondFactorNeeded"
import { PageGate } from "./PageGate"

const h = vi.hoisted(() => ({ path: "/", status: "ready", active: [] as string[], inactive: [] as string[], perms: [] as string[] }))
vi.mock("next/navigation", () => ({ usePathname: () => h.path }))
vi.mock("@/lib/access", () => ({ useAccess: () => ({ status: h.status, mine: h.status === "ready" ? { All: { Active: h.active, Inactive: h.inactive } } : null }) }))
vi.mock("@/lib/useRole", () => ({ useRole: () => ({ can: (perm: string) => h.perms.includes(perm) }) }))
vi.mock("@/lib/secondFactorNeeded", () => ({ needSecondFactor: vi.fn(), openSecurity: vi.fn() }))

const app = join(__dirname, "../../app")
const routes = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return routes(path)
  return name === "page.tsx" ? [dir.slice(app.length) || "/"] : []
})

// A page that sends its requests when it is mounted: a closed one must not be mounted at all.
const asked = vi.fn()
function Page() { asked(); return <p>page</p> }
const open = (path: string) => { h.path = path; return render(<PageGate><Page /></PageGate>) }

beforeEach(() => { asked.mockClear(); vi.mocked(needSecondFactor).mockClear(); h.status = "ready"; h.active = []; h.inactive = []; h.perms = [] })

describe("the door of every page", () => {
  it("knows every route: guarded, or said to be open to anyone in the panel", () => {
    expect(routes(app).filter((route) => !gateOf(route) && !OPEN_PAGES.includes(route))).toEqual([])
  })

  const guarded = routes(app).filter((route) => gateOf(route))

  it.each(guarded)("%s asks for nothing without the right", (route) => {
    open(route)
    expect(asked).not.toHaveBeenCalled()
    expect(screen.queryByText("page")).not.toBeInTheDocument()
    expect(needSecondFactor).not.toHaveBeenCalled()
  })

  it.each(guarded)("%s waits for the rights, says a second factor is needed, and opens with the right awake", (route) => {
    const needs = gateOf(route)!.needs
    h.status = "loading"
    const waiting = open(route)
    expect(asked).not.toHaveBeenCalled()
    waiting.unmount()
    h.status = "ready"
    h.inactive = [needs[0].right]
    const sleeping = open(route)
    expect(asked).not.toHaveBeenCalled()
    // The page says it itself and offers the way there; the window is left to actions.
    expect(needSecondFactor).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Відкрити безпеку" }))
    expect(openSecurity).toHaveBeenCalled()
    sleeping.unmount()
    h.inactive = []
    h.active = [needs[0].right]
    open(route)
    expect(screen.getByText("page")).toBeInTheDocument()
  })

  it("decides by the permission on a server without the access model", () => {
    h.status = "old"
    const shut = open("/laboratory/stands")
    expect(asked).not.toHaveBeenCalled()
    shut.unmount()
    h.perms = ["infrastructure.read"]
    open("/laboratory/stands")
    expect(screen.getByText("page")).toBeInTheDocument()
  })

  it("gives the longer address its own rule", () => {
    expect(gateOf("/access/groups/detail/")).toBe(PAGE_GATES["/access/groups"])
    expect(gateOf("/access/role")).toBe(PAGE_GATES["/access"])
    expect(gateOf("/events")).toBeNull()
  })
})
