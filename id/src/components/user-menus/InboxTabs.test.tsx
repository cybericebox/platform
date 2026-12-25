// @vitest-environment jsdom
// Switching tabs: the rows stay until the new tab answers, and a tab that fails to load never shows another tab's rows.
// The same file in every frontend that runs vitest; the site adapter is mocked, so it tests the shared files only.
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { InboxButton } from "./InboxButton"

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
  Tooltip: ({ children }: { children: ReactNode }) => children,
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
    if (path.includes("since=")) return Promise.resolve({ Cursor: "c1", Items: [], Unread: 1, Counts: { All: 1, Requests: 0, Personal: 0, Activity: 1 } })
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
