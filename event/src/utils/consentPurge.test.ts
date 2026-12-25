// A refusal made on another site of the platform is applied to this site's storage at load.
import { afterEach, describe, expect, it, vi } from "vitest"
import { FUNCTIONAL_STORAGE } from "./storageKeys"

function fakeStorage() {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    keys: () => [...map.keys()].sort(),
  }
}

const necessary = "cib_site_banner_dismissed_1_"

async function load(cookie: string) {
  const local = fakeStorage(), session = fakeStorage()
  for (const name of [...FUNCTIONAL_STORAGE.local, ...FUNCTIONAL_STORAGE.localPrefixes.map((p) => `${p}x`), necessary]) local.setItem(name, "1")
  for (const name of [...FUNCTIONAL_STORAGE.session, ...FUNCTIONAL_STORAGE.sessionPrefixes.map((p) => `${p}x`)]) session.setItem(name, "1")
  const before = [local.keys(), session.keys()]
  const fetch = vi.fn()
  vi.stubGlobal("window", { localStorage: local, sessionStorage: session })
  vi.stubGlobal("document", { cookie })
  vi.stubGlobal("fetch", fetch)
  vi.resetModules()
  await import("./consent")
  return { local, session, before, fetch }
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe("functional storage at load", () => {
  it("is removed when the stored choice refuses it, without a request", async () => {
    vi.stubEnv("NEXT_PUBLIC_DOMAIN", "example.test")
    const { local, session, fetch } = await load("cib_consent=analytics:denied,functional:denied")
    expect(local.keys()).toEqual([necessary])
    expect(session.keys()).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(["", "cib_consent=analytics:denied", "cib_consent=analytics:denied,functional:granted"])("stays with the cookie '%s'", async (cookie) => {
    vi.stubEnv("NEXT_PUBLIC_DOMAIN", "example.test")
    const { local, session, before } = await load(cookie)
    expect([local.keys(), session.keys()]).toEqual(before)
  })
})
