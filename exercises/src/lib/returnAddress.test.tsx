import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"

const path = vi.hoisted(() => ({ current: "/detail" }))
const consent = vi.hoisted(() => ({ functional: true }))
vi.mock("next/navigation", () => ({ usePathname: () => path.current }))
vi.mock("@/lib/origins", () => ({
  mainHost: "cybericebox.local", eventDomain: "cybericebox.local", adminOrigin: "https://admin.cybericebox.local",
  exercisesOrigin: "https://exercises.cybericebox.local", idOrigin: "https://id.cybericebox.local", apiOrigin: "https://api.cybericebox.local",
}))
vi.mock("@/lib/consent", async (original) => ({ ...await original<typeof import("@/lib/consent")>(), functionalAllowed: () => consent.functional }))

import { ReturnContextProvider, useReturnContext } from "@/components/shell/ReturnContext"

const BACK = "https://ctf.cybericebox.local/manage/tasks"
function Probe() {
  return <p data-testid="back">{useReturnContext().returnUrl ?? "none"}</p>
}
const open = () => render(<ReturnContextProvider><Probe /></ReturnContextProvider>)
const shown = () => screen.getByTestId("back").textContent
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  consent.functional = true
  window.sessionStorage.clear()
  window.history.replaceState(null, "", "/")
})

describe("return_to in the address", () => {
  it("is kept for the tab and leaves the address at once, without a new history entry", async () => {
    window.history.replaceState(null, "", `/detail?id=7&return_to=${encodeURIComponent(BACK)}#x`)
    const entries = window.history.length
    const first = open()
    await waitFor(() => expect(window.location.search).toBe("?id=7"))
    expect(window.location.hash).toBe("#x")
    expect(window.history.length).toBe(entries)
    await waitFor(() => expect(shown()).toBe(BACK))
    // A reload, or another page of the site: the remembered value.
    first.unmount()
    open()
    await waitFor(() => expect(shown()).toBe(BACK))
  })

  it("replaces the earlier one on a new arrival, the legacy name too", async () => {
    window.history.replaceState(null, "", `/?return_to=${encodeURIComponent(BACK)}`)
    open().unmount()
    await settle()
    window.history.replaceState(null, "", `/?return=${encodeURIComponent("https://admin.cybericebox.local/events")}`)
    open()
    await waitFor(() => expect(shown()).toBe("https://admin.cybericebox.local/events"))
    await waitFor(() => expect(window.location.search).toBe(""))
  })

  it("drops a foreign value and remembers nothing", async () => {
    window.history.replaceState(null, "", "/?return_to=https%3A%2F%2Fevil.com")
    open()
    await waitFor(() => expect(window.location.search).toBe(""))
    expect(shown()).toBe("none")
  })

  it("stays in the address when it cannot be kept", async () => {
    consent.functional = false
    window.history.replaceState(null, "", `/?return_to=${encodeURIComponent(BACK)}`)
    open()
    await waitFor(() => expect(shown()).toBe(BACK))
    await settle()
    expect(window.location.search).toContain("return_to")
  })
})
