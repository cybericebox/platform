// Conveniences are written only with functional consent.
import { afterEach, describe, expect, it, vi } from "vitest"
import { resolveBack } from "@/lib/backLink"

afterEach(() => { document.cookie = "cib_consent=; path=/; max-age=0" })

const hosts = { domain: "example.test", main: "example.test", api: "api.example.test", id: "id.example.test", admin: "admin.example.test", exercises: "exercises.example.test", eventDomain: "example.test", cookieDomain: "example.test" }
const source = { returnTo: "https://admin.example.test/events", referrer: "", currentHost: "exercises.example.test" }

describe("functional storage", () => {
  it.each([["denied", 0], ["granted", 1]])("the back source with functional consent %s is written %i times", (value, writes) => {
    document.cookie = `cib_consent=analytics:denied,functional:${value}; path=/`
    const setItem = vi.fn()
    resolveBack(source, hosts as never, { setItem, getItem: () => null } as unknown as Storage)
    expect(setItem).toHaveBeenCalledTimes(writes)
  })
})
