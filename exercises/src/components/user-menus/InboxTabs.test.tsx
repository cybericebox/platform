// @vitest-environment jsdom
// Switching tabs: the rows stay until the new tab answers, and a tab that fails to load never shows another tab's rows.
// The same file in every frontend that runs vitest; the site adapter is mocked, so it tests the shared files only.
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { InboxButton } from "@ui/user-menus/InboxButton"

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("./site", () => ({
  SITE: "test",
  INBOX_READ_KEY: "inbox-read",
  canStore: () => false,
  api: { get: api.get, patch: vi.fn(), post: vi.fn() },
  subscribeInbox: (_event: string | undefined, listener: (inbox: { Cursor: string; Unread: number }) => void) => {
    listener({ Cursor: "c1", Unread: 1 })
    return () => {}
  },
  pulseNow: () => {},
  useHeaderText: () => ({ t: (key: string) => key, locale: "uk-UA", keepBrand: (value: string) => value, errorText: () => "error" }),
  useLeaveGuard: () => (go: () => void) => go(),
  Loader: () => <span>loading</span>,
  Empty: ({ message }: { message: string }) => <span>{message}</span>,
  LoadFailed: ({ message }: { message: string }) => <span role="alert">{message}</span>,
  Tooltip: ({ children, off }: { children: ReactNode; off?: boolean }) => <span data-hint={off ? "off" : "on"}>{children}</span>,
}))

const row = { ID: "a", Title: "Row of All", Body: "", Link: "", ReadAt: null, CreatedAt: "2026-10-21T10:00:00Z", Category: "activity" }
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it("keeps the rows while the tab loads, then shows the load failure instead of another tab's rows", async () => {
  let fail: () => void = () => {}
  api.get.mockImplementation((path: string) => {
    if (path.includes("since=")) return Promise.resolve({ Cursor: "c1", Items: [], Unread: 1, Counts: { All: 2, Requests: 0, Personal: 1, Activity: 1 } })
    if (path.includes("category=personal")) return new Promise((_resolve, reject) => { fail = () => reject(new Error("down")) })
    return Promise.resolve({ Items: [row], NextCursor: "" })
  })
  await act(async () => root.render(<InboxButton />))
  await act(async () => container.querySelector("button")!.click())
  expect(document.body.textContent).toContain("Row of All")

  await act(async () => document.getElementById("inbox-tab-personal")!.click())
  expect(document.body.textContent).toContain("Row of All")

  await act(async () => fail())
  expect(document.body.textContent).not.toContain("Row of All")
  expect(document.querySelector("[role=alert]")?.textContent).toBe("inbox.loadError")
})

const answers = (items: object[], counts: object) => (path: string) => {
  if (path.includes("since=")) return Promise.resolve({ Cursor: "c1", Items: [], Unread: 0, Counts: counts })
  return Promise.resolve({ Items: items, NextCursor: "" })
}
const open = async () => {
  await act(async () => root.render(<InboxButton />))
  await act(async () => container.querySelector("button")!.click())
}
const read = { ...row, ID: "b", ReadAt: "2026-10-21T11:00:00Z", Category: "personal" }

it("shows the switcher only with two categories that hold a message, read ones included", async () => {
  api.get.mockImplementation(answers([row, read], { All: 1, Activity: 1 }))
  await open()
  expect([...document.querySelectorAll("[role=tab]")].map((tab) => tab.id)).toEqual(["inbox-tab-all", "inbox-tab-personal", "inbox-tab-activity"])
})

it("has no switcher for one category, and no read-all with nothing to read", async () => {
  api.get.mockImplementation(answers([read], {}))
  await open()
  expect(document.querySelector("[role=tablist]")).toBeNull()
  expect(document.body.textContent).not.toContain("inbox.readAll")
})

it("goes back to All when the chosen category turns out empty", async () => {
  const items: object[] = [row, read]
  // the personal message is gone by the time its tab is read
  api.get.mockImplementation((path: string) => {
    if (path.includes("category=personal")) items.splice(1)
    return path.includes("category=personal") ? Promise.resolve({ Items: [], NextCursor: "" }) : answers([...items], { All: 1, Activity: 1 })(path)
  })
  await open()
  await act(async () => document.getElementById("inbox-tab-personal")!.click())
  expect(document.querySelector("[role=tablist]")).toBeNull()
  expect(document.body.textContent).toContain("Row of All")
})

it("keeps the bell's hint away while its window is open", async () => {
  api.get.mockImplementation(answers([], {}))
  await act(async () => root.render(<InboxButton />))
  expect(container.querySelector("[data-hint]")?.getAttribute("data-hint")).toBe("on")
  await act(async () => container.querySelector("button")!.click())
  expect(container.querySelector("[data-hint]")?.getAttribute("data-hint")).toBe("off")
})
