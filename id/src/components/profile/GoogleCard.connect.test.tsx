// @vitest-environment jsdom
// Connecting Google is one press: the confirmation, if the server wants one, is the common dialog (api/client).
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const post = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), apiPost: post }))

import { ApiError } from "@/api/client"
import { GoogleCard } from "./GoogleCard"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const account = { ID: "u1", FirstName: "A", LastName: "B", Email: "olena@example.com", Picture: "", EmailConfirmed: true, Role: "user", Providers: [], HasPassword: true, CreatedAt: "" }
const HERE = "https://id.cybericebox.local/profile/?tab=security&section=google"

describe("GoogleCard connect", () => {
  let host: HTMLElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, href: HERE, origin: "https://id.cybericebox.local" })
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  })
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

  const connect = async () => {
    await act(async () => { root.render(<GoogleCard account={account} linkError={null} onUpdated={() => {}} />) })
    const button = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("Підключити Google"))!
    await act(async () => { button.click() })
  }

  it("asks for no password and goes to Google", async () => {
    post.mockResolvedValueOnce({ Url: "https://accounts.google.com/o/oauth2" })
    await connect()
    expect(post).toHaveBeenCalledWith("/api/auth/google/link", undefined)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(window.location.href).toBe("https://accounts.google.com/o/oauth2")
  })

  it("a cancelled confirmation says so and stays", async () => {
    post.mockRejectedValueOnce(new ApiError(401, null, undefined, undefined, 53801))
    await connect()
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Підтвердьте, що це ви")
    expect(window.location.href).toBe(HERE)
  })
})
