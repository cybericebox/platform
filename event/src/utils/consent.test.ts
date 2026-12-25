// @vitest-environment jsdom
// Cookie consent (Google Consent Mode v2): denied by default; accept all / save choice
// map to analytics_storage only; the choice is one cookie on the parent domain.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as consent from "./consent"

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void }

function clearCookies() {
  for (const c of document.cookie.split("; ").filter(Boolean)) document.cookie = `${c.split("=")[0]}=; path=/; max-age=0`
}

describe("consent", () => {
  let calls: unknown[][]
  beforeEach(() => {
    process.env.NEXT_PUBLIC_DOMAIN = "localhost"
    clearCookies()
    calls = []
    ;(window as GtagWindow).gtag = (...args: unknown[]) => calls.push(args)
  })
  afterEach(() => {
    delete (window as GtagWindow).gtag
    process.env.NEXT_PUBLIC_DOMAIN = "localhost"
    clearCookies()
  })

  it("defaults every Consent Mode signal to denied", () => {
    expect(consent.CONSENT_DEFAULTS).toEqual({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    })
    const boot = consent.gtagBootScript("G-TEST")
    expect(boot.indexOf('"consent","default"')).toBeLessThan(boot.indexOf('"config"'))
    expect(boot).toContain('"ad_storage":"denied"')
  })

  it("the boot script grants analytics only for a stored analytics:granted", () => {
    const run = (cookie: string) => {
      const w = { dataLayer: [] as ArrayLike<unknown>[] }
      new Function("window", "document", "dataLayer", consent.gtagBootScript("G-TEST"))(w, { cookie }, w.dataLayer)
      return w.dataLayer.map((a) => Array.from(a)).filter((c) => c[0] === "consent").map((c) => c[1])
    }
    expect(run("")).toEqual(["default"])
    expect(run("cib_consent=analytics:denied")).toEqual(["default"])
    expect(run("cib_theme=dark; cib_consent=analytics:granted")).toEqual(["default", "update"])
  })

  it("accept all grants analytics_storage only", () => {
    expect(consent.consentUpdate(consent.ACCEPT_ALL)).toEqual({ analytics_storage: "granted" })
    consent.saveConsent(consent.ACCEPT_ALL)
    expect(calls).toEqual([["consent", "update", { analytics_storage: "granted" }]])
    expect(consent.readConsent()).toEqual({ analytics: true, functional: true })
  })

  it("customize: save choice with analytics on grants it", () => {
    consent.saveConsent({ analytics: true, functional: true })
    expect(calls).toEqual([["consent", "update", { analytics_storage: "granted" }]])
    expect(consent.readConsent()).toEqual({ analytics: true, functional: true })
  })

  it("customize: save choice with analytics off keeps everything denied", () => {
    document.cookie = "_ga=GA1.1.1; path=/"
    consent.saveConsent({ analytics: false, functional: false })
    expect(calls).toEqual([["consent", "update", { analytics_storage: "denied" }]])
    expect(consent.readConsent()).toEqual({ analytics: false, functional: false })
    expect(document.cookie).not.toMatch(/_ga/)
  })

  it("save choice with analytics off after accepting drops GA cookies", () => {
    document.cookie = "_ga=GA1.1.1; path=/"
    document.cookie = "_ga_TEST=GS1.1; path=/"
    consent.saveConsent({ analytics: false, functional: false })
    expect(calls).toEqual([["consent", "update", { analytics_storage: "denied" }]])
    expect(consent.readConsent()).toEqual({ analytics: false, functional: false })
    expect(document.cookie).not.toMatch(/_ga/)
  })

  it("writes the choice per category to one cookie on the parent domain", () => {
    expect(consent.consentCookie(consent.ACCEPT_ALL, { domain: "cybericebox.com", secure: true })).toBe(
      "cib_consent=analytics:granted,functional:granted; path=/; max-age=31536000; SameSite=Lax; domain=.cybericebox.com; Secure",
    )
    expect(consent.consentCookie({ analytics: false, functional: false }, { secure: false })).toBe("cib_consent=analytics:denied,functional:denied; path=/; max-age=31536000; SameSite=Lax")
    process.env.NEXT_PUBLIC_DOMAIN = "cybericebox.com"
    const writes: string[] = []
    const desc = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!
    Object.defineProperty(document, "cookie", { configurable: true, get: () => "", set: (s: string) => writes.push(s) })
    try {
      consent.saveConsent(consent.ACCEPT_ALL)
    } finally {
      Object.defineProperty(document, "cookie", desc)
    }
    expect(writes[0]).toMatch(/^cib_consent=analytics:granted,functional:granted; .*domain=\.cybericebox\.com/)
  })

  it("reads the stored choice back from the cookie string", () => {
    expect(consent.parseConsent("cib_theme=dark; cib_consent=analytics:granted,functional:denied")).toEqual({ analytics: true, functional: false })
    expect(consent.parseConsent("cib_consent=analytics:denied,functional:granted")).toEqual({ analytics: false, functional: true })
    expect(consent.parseConsent("xcib_consent=analytics:granted,functional:granted")).toBeNull()
    // the older format (analytics only) counts as no choice: the visitor is asked again
    expect(consent.parseConsent("cib_consent=analytics:granted")).toBeNull()
    expect(consent.parseConsent("cib_consent=granted")).toBeNull()
    expect(consent.parseConsent("")).toBeNull()
  })

  it("shows the banner until a choice exists", () => {
    expect(consent.shouldShowBanner(null)).toBe(true)
    expect(consent.shouldShowBanner({ analytics: true, functional: false })).toBe(false)
    expect(consent.shouldShowBanner({ analytics: false, functional: false })).toBe(false)
  })

  it("writes functional data only with functional consent and removes it when it is withdrawn", () => {
    const fetched: string[] = []
    vi.stubGlobal("fetch", (url: string, init: { method?: string }) => { fetched.push(`${init.method} ${url}`); return Promise.resolve(new Response()) })
    try {
      expect(consent.functionalAllowed()).toBe(false)
      consent.saveConsent({ analytics: false, functional: true })
      expect(consent.functionalAllowed()).toBe(true)
      expect(fetched).toEqual([])
      localStorage.setItem("cib_inbox_read", "1")
      localStorage.setItem("cib_tower_collapsed", "1")
      localStorage.setItem("cib_site_banner_dismissed_1_", "1")
      sessionStorage.setItem("cib_return_admin", "x")
      document.cookie = "cib_signed_in=1; path=/"
      consent.saveConsent({ analytics: false, functional: false })
      expect(consent.functionalAllowed()).toBe(false)
      expect(localStorage.getItem("cib_inbox_read")).toBeNull()
      expect(localStorage.getItem("cib_tower_collapsed")).toBeNull()
      expect(sessionStorage.getItem("cib_return_admin")).toBeNull()
      // the user's own banner choice is necessary and stays
      expect(localStorage.getItem("cib_site_banner_dismissed_1_")).toBe("1")
      expect(document.cookie).not.toContain("cib_signed_in")
      expect(fetched).toHaveLength(1)
      expect(fetched[0]).toMatch(/^DELETE https:\/\/api\..*\/api\/auth\/last-email$/)
    } finally {
      vi.unstubAllGlobals()
      localStorage.clear()
      sessionStorage.clear()
    }
  })
})
