import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const consent = vi.hoisted(() => ({ functional: true }))
const link = vi.hoisted(() => ({ safe: "https://admin.cybericebox.local/users" }))
vi.mock("@/lib/consent", async (original) => ({ ...await original<typeof import("@/lib/consent")>(), functionalAllowed: () => consent.functional }))
vi.mock("@/lib/useBackLink", () => ({
  resolveIdBack: (param: string, _referrer: string, _host: string, storage: Storage | null) => {
    if (param !== link.safe) return null
    storage?.setItem("cib_back", param)
    return { kind: "admin", href: param }
  },
}))
vi.mock("@/lib/auth", () => ({ safeReturnTo: (value: string, fallback: string) => value === link.safe || value.startsWith("https://id.") ? value : fallback }))

import { cleanReturnAddress } from "./returnAddress"

let address = new URL("https://id.cybericebox.local/profile/")
const data = new Map<string, string>()
const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) }
const open = (param: string) => {
  address = new URL(`https://id.cybericebox.local/profile/?tab=security&return_to=${encodeURIComponent(param)}`)
  cleanReturnAddress(param)
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  consent.functional = true
  data.clear()
  vi.stubGlobal("document", { referrer: "" })
  vi.stubGlobal("window", {
    sessionStorage: storage, setTimeout,
    get location() { return { href: address.href, hostname: address.hostname, search: address.search } },
    history: { replaceState: (_state: unknown, _title: string, url: string) => { address = new URL(url, address) } },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("cleanReturnAddress", () => {
  it("takes a kept value out of the address and leaves the rest", async () => {
    open(link.safe)
    await vi.waitFor(() => expect(window.location.search).toBe("?tab=security"))
    expect(data.get("cib_back")).toBe(link.safe)
  })

  it("drops a foreign value", async () => {
    open("https://evil.com/")
    await vi.waitFor(() => expect(window.location.search).toBe("?tab=security"))
  })

  it.each([["without functional consent", false, link.safe], ["for a target that is no back link", true, "https://id.cybericebox.local/x"]])("keeps it in the address %s", async (_label, functional, param) => {
    consent.functional = functional
    open(param)
    await settle()
    expect(window.location.search).toContain("return_to")
  })
})
