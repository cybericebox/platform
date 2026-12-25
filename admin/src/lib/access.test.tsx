import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { AccessProvider, useAccess, useManagesAccounts } from "./access"

vi.mock("@/lib/useRole", () => ({ useRole: () => ({ identity: "me:0", role: "super_admin", can: () => true }) }))

function Probe() {
  const { status, held } = useAccess()
  const manages = useManagesAccounts()
  return <p>{status} {held.size} {String(manages({ Role: "admin" }))}</p>
}

describe("a backend without the access model", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  it("leaves the panel deciding by the role, as before", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("404 page not found", { status: 404 })))
    render(<AccessProvider><Probe /></AccessProvider>)
    expect(await screen.findByText("old 0 true")).toBeInTheDocument()
  })
})
