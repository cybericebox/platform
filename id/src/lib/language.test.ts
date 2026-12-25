import { runInNewContext } from "node:vm"
import { describe, expect, it, vi } from "vitest"
import { LANGUAGE_BOOT_SCRIPT, appPath, barePath, pageIn } from "./language"

// The head script in a fake page: what it does with an address and a cookie.
function boot(address: string, cookie = "") {
  const url = new URL(address.startsWith("https:") ? address : "https://id.example.test" + address)
  const replace = vi.fn()
  const stop = vi.fn()
  const meta: { name?: string; content?: string }[] = []
  runInNewContext(LANGUAGE_BOOT_SCRIPT, {
    window: { location: { pathname: url.pathname, search: url.search, hash: url.hash, replace }, stop },
    document: { cookie, createElement: () => ({}), head: { appendChild: (node: object) => meta.push(node) } },
  })
  return { to: replace.mock.calls[0]?.[0] as string | undefined, stopped: stop.mock.calls.length, meta }
}

describe("language boot script", () => {
  it("leaves a page alone without a choice or with Ukrainian", () => {
    for (const cookie of ["", "cib_lang=uk", "cib_lang=english", "xcib_lang=en"]) expect(boot("/sign-in/", cookie).to).toBeUndefined()
  })

  it("moves to /en keeping query and hash, before the rest of the page runs", () => {
    const moved = boot("/sign-in/?reauth=1&return_to=https%3A%2F%2Fa.test%2F#x", "a=1; cib_lang=en")
    expect(moved.to).toBe("/en/sign-in/?reauth=1&return_to=https%3A%2F%2Fa.test%2F#x")
    expect(moved.stopped).toBe(1)
    expect(moved.meta).toEqual([])
    expect(boot("/", "cib_lang=en; b=2").to).toBe("/en/")
  })

  it("sends no Referer when the address holds a one-time token", () => {
    for (const address of ["/reset-password/?token=abc", "/confirm-email/?a=1&code=abc"]) {
      const moved = boot(address, "cib_lang=en")
      expect(moved.to).toBe(`/en${address}`)
      expect(moved.meta).toEqual([{ name: "referrer", content: "no-referrer" }])
    }
  })

  it("moves an English address back for a visitor who chose Ukrainian", () => {
    expect(boot("/en/sign-in/?a=1#x", "cib_lang=uk").to).toBe("/sign-in/?a=1#x")
    expect(boot("/en", "cib_lang=uk").to).toBe("/")
    const moved = boot("/en/reset-password/?token=abc", "cib_lang=uk")
    expect(moved.meta).toEqual([{ name: "referrer", content: "no-referrer" }])
  })

  it("stays where address and cookie agree, and without a choice, so it cannot loop", () => {
    for (const address of ["/en", "/en/", "/en/sign-in/", "/en/no-such-page"]) {
      expect(boot(address, "cib_lang=en").to).toBeUndefined()
      expect(boot(address).to).toBeUndefined()
    }
    // a path that only starts with the letters is not English
    expect(boot("/enrol/", "cib_lang=en").to).toBe("/en/enrol/")
    expect(boot("/enrol/", "cib_lang=uk").to).toBeUndefined()
    // every move ends: the target is followed until it stays
    for (const cookie of ["cib_lang=en", "cib_lang=uk"]) {
      for (const start of ["/en/en/en/x", "/en//en/x", "//en", "/sign-in/"]) {
        let address: string | undefined = "https://id.example.test" + start
        let moves = 0
        while ((address = boot(address, cookie).to) !== undefined) {
          address = "https://id.example.test" + address
          expect(++moves).toBeLessThan(5)
        }
      }
    }
  })
})

describe("language paths", () => {
  it("never builds an address of another site", () => {
    const site = "https://id.example.test"
    for (const pathname of ["/en//evil.com/", "/en/\\evil.com", "//evil.com", "/\\evil.com", "/en/\\/evil.com", "/en", "/english/"]) {
      for (const lang of ["uk", "en"] as const) {
        const target = pageIn(lang, { pathname, search: "", hash: "" })
        expect(new URL(target, site).origin, `${lang} ${pathname}`).toBe(site)
      }
      // the head script builds its own address
      for (const cookie of ["cib_lang=en", "cib_lang=uk"]) {
        const moved = boot(site + pathname, cookie).to
        if (moved) expect(new URL(moved, site).origin, `boot ${cookie} ${pathname}`).toBe(site)
      }
    }
    expect(barePath("/en//evil.com/")).toBe("/evil.com/")
    expect(barePath("/en/\\evil.com")).toBe("/evil.com")
    expect(barePath("//evil.com")).toBe("/evil.com")
    expect(barePath("/english/")).toBe("/english/")
  })

  it("strips the prefix and moves a page between the languages", () => {
    expect(barePath("/en/profile/")).toBe("/profile/")
    expect(barePath("/en")).toBe("/")
    expect(barePath("/enrol/")).toBe("/enrol/")
    const place = { pathname: "/en/sign-up/", search: "?return_to=x", hash: "#h" }
    expect(pageIn("uk", place)).toBe("/sign-up/?return_to=x#h")
    expect(pageIn("en", place)).toBe("/en/sign-up/?return_to=x#h")
    expect(appPath("/sign-in/")).toBe("/sign-in/")
  })
})
