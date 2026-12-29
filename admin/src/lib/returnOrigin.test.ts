import { describe, expect, it } from "vitest"
import { cleanEventReturn, readEventReturn, validEventReturn, withAdminOrigin } from "./returnOrigin"

const DOMAIN = "example.org"
const HOSTS = ["example.org", "api.example.org", "id.example.org", "admin.example.org", "exercises.example.org"]
const store = () => { const data = new Map<string, string>(); return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } }

describe("event return origin", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const manage = "https://ctf.example.org/manage"
  const arrive = (query: string) => window.history.replaceState(null, "", `/users${query}`)

  it.each([["granted", "?page=2"], ["denied", ""]])("takes ?from= out of the address only once it is kept (functional %s)", async (functional, cleaned) => {
    document.cookie = `cib_consent=analytics:denied,functional:${functional}; path=/`
    const storage = store()
    const search = `?page=2&from=${encodeURIComponent(manage)}&from_name=CTF`
    arrive(search)
    cleanEventReturn(search, storage, DOMAIN, HOSTS)
    await settle()
    expect(window.location.search).toBe(cleaned || search)
    if (cleaned) expect(readEventReturn("", storage, DOMAIN, HOSTS)?.url).toBe(manage)
    document.cookie = "cib_consent=; path=/; max-age=0"
  })

  it("leaves another meaning of from alone", async () => {
    arrive("?from=2026-01-01")
    cleanEventReturn("?from=2026-01-01", store(), DOMAIN, HOSTS)
    await settle()
    expect(window.location.search).toBe("?from=2026-01-01")
  })

  it("accepts only an event host's /manage over https", () => {
    expect(validEventReturn("https://ctf.example.org/manage/stands?a=1#x", DOMAIN)).toBe("https://ctf.example.org/manage/stands?a=1")
    expect(validEventReturn("https://ctf.example.org/manage", DOMAIN)).toBe("https://ctf.example.org/manage")
    for (const bad of ["https://evil.com/manage", "https://ctf.example.org.evil.com/manage", "http://ctf.example.org/manage", "https://ctf.example.org/managed", "https://ctf.example.org/", "https://a.b.example.org/manage", "https://admin.example.org/manage", "https://id.example.org/manage", "https://u:p@ctf.example.org/manage", "https://ctf.example.org:8443/manage", "javascript:alert(1)", "", null])
      expect(validEventReturn(bad, DOMAIN, HOSTS), String(bad)).toBeNull()
    expect(validEventReturn("https://ctf.example.org/manage", "")).toBeNull()
  })

  it("keeps the origin for the session only with functional consent", () => {
    document.cookie = "cib_consent=analytics:denied,functional:denied; path=/"
    const storage = store()
    const search = `?from=${encodeURIComponent("https://ctf.example.org/manage")}&from_name=${encodeURIComponent("CTF 2027")}`
    expect(readEventReturn(search, storage, DOMAIN, HOSTS)).toEqual({ url: "https://ctf.example.org/manage", name: "CTF 2027" })
    expect(readEventReturn("", storage, DOMAIN, HOSTS)).toBeNull()
    document.cookie = "cib_consent=; path=/; max-age=0"
  })

  it("remembers the origin with the event name for the session", () => {
    document.cookie = "cib_consent=analytics:denied,functional:granted; path=/"
    const storage = store()
    const search = `?from=${encodeURIComponent("https://ctf.example.org/manage")}&from_name=${encodeURIComponent("CTF 2027")}`
    expect(readEventReturn(search, storage, DOMAIN, HOSTS)).toEqual({ url: "https://ctf.example.org/manage", name: "CTF 2027" })
    expect(readEventReturn("", storage, DOMAIN, HOSTS)).toEqual({ url: "https://ctf.example.org/manage", name: "CTF 2027" })
    expect(readEventReturn("?from=https%3A%2F%2Fevil.com%2Fmanage", store(), DOMAIN, HOSTS)).toBeNull()
  })

  it("adds this admin page to a link", () => {
    expect(withAdminOrigin("https://ctf.example.org/manage/stands", "https://admin.example.org/labs")).toBe("https://ctf.example.org/manage/stands?from=https%3A%2F%2Fadmin.example.org%2Flabs")
    expect(withAdminOrigin("https://ctf.example.org/manage", "")).toBe("https://ctf.example.org/manage")
  })
})
