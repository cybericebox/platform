import { useEffect } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { RECHECK_AFTER_MS, RoleProvider, useRole } from "./useRole"
import { ACCESS_REFUSED_EVENT, recall, useCachedState } from "./pageCache"
import { fetchMe, type Me } from "./auth"

vi.mock("./auth", () => ({ fetchMe: vi.fn() }))

const me = (ID: string, Permissions: string[] = ["events.read"]) => ({ ID, Role: "admin", Permissions }) as Me

// A page as the screens are built: shows what is kept at once, then what its read answers.
function Page({ answer }: { answer?: string }) {
  const [value, setValue] = useCachedState<string>("page", "nothing")
  useEffect(() => { if (answer) setValue(answer) }, [answer, setValue])
  return <span data-testid="page">{value}</span>
}

function Shell({ answer }: { answer?: string }) {
  const { me, identity } = useRole()
  return <><span data-testid="who">{me?.ID ?? "nobody"}</span><Page key={identity} answer={answer} /></>
}

async function comeBack() {
  vi.setSystemTime(Date.now() + RECHECK_AFTER_MS + 1)
  await act(async () => { window.dispatchEvent(new Event("focus")) })
}

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }))
afterEach(() => { vi.useRealTimers(); vi.mocked(fetchMe).mockReset() })

describe("what the pages read belongs to one account", () => {
  async function open() {
    vi.mocked(fetchMe).mockResolvedValue(me("a"))
    const view = render(<RoleProvider><Shell answer="private data of a" /></RoleProvider>)
    await screen.findByText("private data of a")
    view.rerender(<RoleProvider><Shell /></RoleProvider>)
    return view
  }

  it("keeps it while the same account comes back to the tab", async () => {
    await open()
    await comeBack()
    expect(screen.getByTestId("page")).toHaveTextContent("private data of a")
    expect(recall("page")).toBe("private data of a")
  })

  it.each([
    ["another account", me("b")],
    ["other rights", me("a", [])],
    ["signed out", null],
  ])("drops it for %s", async (_name, next) => {
    await open()
    vi.mocked(fetchMe).mockResolvedValue(next)
    await comeBack()
    expect(screen.getByTestId("page")).toHaveTextContent("nothing")
    expect(recall("page")).toBeUndefined()
  })

  it.each([
    ["a right is added", me("a", ["events.read", "users.read"])],
    ["a right becomes wider", me("a", ["events"])],
    ["the role grows", { ...me("a"), Role: "super_admin" } as Me],
  ])("goes on with the page when %s", async (_name, next) => {
    await open()
    const page = screen.getByTestId("page")
    vi.mocked(fetchMe).mockResolvedValue(next)
    await comeBack()
    expect(screen.getByTestId("page")).toBe(page)
    expect(recall("page")).toBe("private data of a")
  })

  it("drops it for a lower role with the same rights", async () => {
    await open()
    vi.mocked(fetchMe).mockResolvedValue({ ...me("a"), Role: "admin_viewer" } as Me)
    await comeBack()
    expect(recall("page")).toBeUndefined()
  })

  it("checks again when the server refuses a request", async () => {
    await open()
    vi.mocked(fetchMe).mockResolvedValue(me("a", []))
    vi.setSystemTime(Date.now() + RECHECK_AFTER_MS + 1)
    await act(async () => { window.dispatchEvent(new Event(ACCESS_REFUSED_EVENT)) })
    expect(recall("page")).toBeUndefined()
  })

  it("keeps the signed-in page when a re-check does not get through", async () => {
    await open()
    vi.mocked(fetchMe).mockRejectedValue(new Error("boom"))
    await comeBack()
    expect(screen.getByTestId("who")).toHaveTextContent("a")
    expect(screen.getByTestId("page")).toHaveTextContent("private data of a")
  })
})
