// @vitest-environment jsdom
// Connecting Google without a password needs a recent sign-in: the old one leads to a new one, with reauth=1.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post }))

import { ApiError } from "@/api/client"
import { GoogleCard } from "./GoogleCard"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account = { ID: "u1", FirstName: "A", LastName: "B", Email: "olena@example.com", Picture: "", EmailConfirmed: true, Role: "user", Providers: [], HasPassword: false, CreatedAt: "" }
const HERE = "https://id.cybericebox.local/profile/?tab=security&section=google"

describe("GoogleCard on an old sign-in", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, href: HERE, origin: "https://id.cybericebox.local" })
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

  it("goes to a new sign-in with reauth=1 and comes back to the Google page", async () => {
    post.mockRejectedValueOnce(new ApiError(403, null, undefined, undefined, 60429))
    await act(async () => { root.render(<GoogleCard account={account} linkError={null} onUpdated={() => {}} />) })
    const connect = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Підключити Google"))!
    await act(async () => { connect.click() })
    const url = new URL(window.location.href)
    expect(url.pathname).toBe("/sign-in/")
    expect(url.searchParams.get("reauth")).toBe("1")
    expect(url.searchParams.get("return_to")).toBe(HERE)
  })
})
