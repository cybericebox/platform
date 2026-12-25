// Cookie consent (Google Consent Mode v2): denied by default; accept all / save choice
// map to analytics_storage only; the choice is one cookie on the parent domain.
import { afterEach, describe, expect, it, vi } from "vitest"
import * as consent from "./consent"

// Minimal browser globals: a cookie jar that records every write, and a gtag spy.
function fakeBrowser(protocol = "https:") {
  const writes: string[] = []
  const gtag = vi.fn()
  const jar = new Map<string, string>()
  vi.stubGlobal("document", {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
    set cookie(s: string) {
      writes.push(s)
      const [k, v] = s.split("; ")[0].split("=")
      if (/max-age=0\b/.test(s)) jar.delete(k)
      else jar.set(k, v)
    },
  })
  vi.stubGlobal("location", { protocol })
  const fetched: string[] = []
  vi.stubGlobal("fetch", (url: string, init: { method?: string }) => { fetched.push(`${init.method} ${url}`); return Promise.resolve(new Response()) })
  vi.stubGlobal("window", { gtag, dispatchEvent: () => true })
  return { writes, gtag, jar, fetched }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("consent", () => {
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

  it("grants analytics in the boot script only for a stored analytics:granted", () => {
    const run = (cookie: string) => {
      const w = { dataLayer: [] as unknown[] }
      new Function("window", "document", "dataLayer", consent.gtagBootScript("G-TEST"))(w, { cookie }, w.dataLayer)
      return (w.dataLayer as ArrayLike<unknown>[]).map((a) => Array.from(a)).filter((c) => c[0] === "consent").map((c) => c[1])
    }
    expect(run("")).toEqual(["default"])
    expect(run("cib_consent=analytics:denied")).toEqual(["default"])
    expect(run("cib_theme=dark; cib_consent=analytics:granted")).toEqual(["default", "update"])
  })

  it("accept all grants analytics_storage only", () => {
    expect(consent.consentUpdate(consent.ACCEPT_ALL)).toEqual({ analytics_storage: "granted" })
    const { gtag } = fakeBrowser()
    consent.saveConsent(consent.ACCEPT_ALL)
    expect(gtag.mock.calls).toEqual([["consent", "update", { analytics_storage: "granted" }]])
    expect(consent.readConsent()).toEqual({ analytics: true, functional: true })
  })

  it("customize: save choice with analytics on grants it", () => {
    const { gtag } = fakeBrowser()
    consent.saveConsent({ analytics: true, functional: true })
    expect(gtag.mock.calls).toEqual([["consent", "update", { analytics_storage: "granted" }]])
    expect(consent.readConsent()).toEqual({ analytics: true, functional: true })
  })

  it("customize: save choice with analytics off keeps everything denied", () => {
    const { gtag, jar } = fakeBrowser()
    jar.set("_ga", "GA1.1.1")
    consent.saveConsent({ analytics: false, functional: false })
    expect(gtag.mock.calls).toEqual([["consent", "update", { analytics_storage: "denied" }]])
    expect(consent.readConsent()).toEqual({ analytics: false, functional: false })
    expect(jar.has("_ga")).toBe(false)
  })

  it("save choice with analytics off after accepting drops GA cookies", () => {
    const { gtag, jar } = fakeBrowser()
    jar.set("_ga", "GA1.1.1")
    jar.set("_ga_TEST", "GS1.1")
    consent.saveConsent({ analytics: false, functional: false })
    expect(gtag.mock.calls).toEqual([["consent", "update", { analytics_storage: "denied" }]])
    expect(consent.readConsent()).toEqual({ analytics: false, functional: false })
    expect(jar.has("_ga") || jar.has("_ga_TEST")).toBe(false)
  })

  it("writes the choice per category to one cookie on the parent domain", () => {
    expect(consent.consentCookie(consent.ACCEPT_ALL, { domain: "cybericebox.com", secure: true })).toBe(
      "cib_consent=analytics:granted,functional:granted; path=/; max-age=31536000; SameSite=Lax; domain=.cybericebox.com; Secure",
    )
    expect(consent.consentCookie({ analytics: false, functional: false }, { secure: false })).toBe("cib_consent=analytics:denied,functional:denied; path=/; max-age=31536000; SameSite=Lax")
    vi.stubEnv("NEXT_PUBLIC_DOMAIN", "cybericebox.com")
    const { writes } = fakeBrowser()
    consent.saveConsent(consent.ACCEPT_ALL)
    expect(writes[0]).toMatch(/^cib_consent=analytics:granted,functional:granted; .*domain=\.cybericebox\.com; Secure$/)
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
    const { jar, fetched } = fakeBrowser()
    expect(consent.functionalAllowed()).toBe(false)
    consent.saveConsent({ analytics: false, functional: true })
    expect(consent.functionalAllowed()).toBe(true)
    expect(fetched).toEqual([])
    const removed: string[] = []
    const store = (keys: string[]) => ({ length: keys.length, key: (i: number) => keys[i] ?? null, removeItem: (k: string) => { removed.push(k) } })
    vi.stubGlobal("window", {
      gtag: vi.fn(), dispatchEvent: () => true,
      localStorage: store(["cib_inbox_read", "cib_site_banner_dismissed_1_"]),
      sessionStorage: store(["cib_back", "cib_draft_profile_name_u1", "cib_setup_draft_t", "cib_url_token_/reset-password/"]),
    })
    jar.set("cib_signed_in", "1")
    consent.saveConsent({ analytics: false, functional: false })
    expect(consent.functionalAllowed()).toBe(false)
    expect(removed).toEqual(expect.arrayContaining(["cib_inbox_read", "cib_back"]))
    // necessary keys stay: form drafts (typed by the person), the user's own banner choice and the one-time link token
    expect(removed).not.toContain("cib_draft_profile_name_u1")
    expect(removed).not.toContain("cib_setup_draft_t")
    expect(removed).not.toContain("cib_site_banner_dismissed_1_")
    expect(removed).not.toContain("cib_url_token_/reset-password/")
    expect(jar.has("cib_signed_in")).toBe(false)
    expect(fetched).toHaveLength(1)
    expect(fetched[0]).toMatch(/^DELETE https:\/\/api\..*\/api\/auth\/last-email$/)
  })
})

describe("cookie policy link", () => {
  it("opens in a new tab, so the panel and its toggles stay", () => {
    expect(consent.POLICY_LINK_ATTRS).toEqual({ target: "_blank", rel: "noopener noreferrer" })
  })

  it("the first layer offers refusing beside accepting, one click each", async () => {
    const { readFileSync } = await import("node:fs")
    const { join } = await import("node:path")
    const code = readFileSync(join(__dirname, "../components/ConsentBanner.tsx"), "utf8")
    const first = code.slice(code.indexOf('if (shown === "banner")'), code.indexOf("cb-consent cb-consent--panel"))
    expect(first).toMatch(/choose\(NECESSARY_ONLY\)[^\n]*\n[^\n]*choose\(ACCEPT_ALL\)/)
    expect(consent.NECESSARY_ONLY).toEqual({ analytics: false, functional: false })
  })

  it("every link in the banner spreads POLICY_LINK_ATTRS, says so in aria-label and stops the click", async () => {
    const ts = (await import("typescript")).default
    const { readFileSync } = await import("node:fs")
    const { join } = await import("node:path")
    const code = readFileSync(join(__dirname, "../components/ConsentBanner.tsx"), "utf8")
    const sf = ts.createSourceFile("ConsentBanner.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const anchors: import("typescript").JsxOpeningLikeElement[] = []
    const visit = (n: import("typescript").Node) => {
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === "a") anchors.push(n)
      ts.forEachChild(n, visit)
    }
    visit(sf)
    expect(anchors.length).toBeGreaterThan(0)
    for (const a of anchors) {
      const attrs = a.attributes.properties.map((p) => p.getText(sf))
      expect(attrs).toContain("{...POLICY_LINK_ATTRS}")
      // the short line of a phone has its own short name
      expect(attrs.some((x) => /^aria-label=\{t\("consent\.policyLink(Short)?NewTab"\)/.test(x))).toBe(true)
      expect(attrs.some((x) => x.includes("stopPropagation"))).toBe(true)
    }
  })

  it("the panel has only 'Save choice' and 'Accept all' (no 'Reject all')", async () => {
    const { readFileSync } = await import("node:fs")
    const { join } = await import("node:path")
    const code = readFileSync(join(__dirname, "../components/ConsentBanner.tsx"), "utf8")
    expect(code).toContain('t("consent.saveChoice")')
    expect(code).not.toContain("consent.rejectAll")
    expect(code).not.toContain("consent.acceptSelected")
  })

  it("the GA config never carries the query or the hash of the page or the referrer", () => {
    const w = { dataLayer: [] as unknown[] }
    const loc = { origin: "https://id.cybericebox.local", pathname: "/reset-password/", href: "https://id.cybericebox.local/reset-password/?token=SECRET&return_to=https%3A%2F%2Fx#SECRET2" }
    new Function("window", "document", "dataLayer", "location", consent.gtagBootScript("G-TEST"))(
      w, { cookie: "cib_consent=analytics:granted", referrer: "https://admin.cybericebox.local/users?token=SECRET3" }, w.dataLayer, loc)
    const calls = (w.dataLayer as ArrayLike<unknown>[]).map((a) => Array.from(a))
    expect(JSON.stringify(calls)).not.toMatch(/SECRET|return_to|token/)
    const config = calls.find((c) => c[0] === "config")!
    expect(config[2]).toEqual({ page_location: "https://id.cybericebox.local/reset-password/", page_referrer: "https://admin.cybericebox.local/users" })
  })

  it("loads GA only after analytics consent", () => {
    expect(consent.shouldLoadAnalytics("G-TEST", null)).toBe(false)
    expect(consent.shouldLoadAnalytics("G-TEST", { analytics: false, functional: false })).toBe(false)
    expect(consent.shouldLoadAnalytics("", { analytics: true, functional: false })).toBe(false)
    expect(consent.shouldLoadAnalytics("G-TEST", { analytics: true, functional: false })).toBe(true)
  })

  it("the page address for GA is the origin and the path only", () => {
    expect(consent.analyticsPageLocation({ origin: "https://id.x", pathname: "/setup/" })).toBe("https://id.x/setup/")
  })
})

