import { describe, expect, it } from "vitest"
import { bannerHref, bannerText, isDismissed, parseBanners, rememberDismissed, sortBanners, type SiteBanner } from "./siteBanners"

const banner = (fields: Partial<SiteBanner> = {}): SiteBanner => ({ ID: "b1", Text: "Планові роботи", LinkURL: "", LinkLabel: "", Level: "info", Dismissible: true, Version: 1, ...fields })

function memoryStorage() {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map }
}
const brokenStorage = {
  getItem: () => { throw new Error("blocked") },
  setItem: () => { throw new Error("blocked") },
}

// The same table as in the other apps and in the backend (siteBanner/banner_test.go).
const GOOD_LINKS = [
  "/",
  "/help",
  "/events?tab=1#top",
  "/a/b/",
  "/search?next=//x",
  "https://example.test",
  "https://example.test/a?b=1#c",
  "HTTP://Example.test/path",
  "https://example.test:8443/x",
  "https://приклад.укр/шлях",
]
const BAD_LINKS = [
  "",
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  "data:text/html,x",
  "vbscript:x",
  "mailto:a@example.test",
  "//evil.example",
  "///evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "/ /evil.example",
  "/..//evil.example",
  "/.//evil.example",
  "/a\u00a0b",
  "help",
  "#top",
  "https:evil.example",
  "https:/evil.example",
  "https:///evil.example",
  "https://",
  "https://user@evil.example",
  "https://user:pass@evil.example",
  "https://exa mple.test",
  "https://example.test\\@evil.example",
  "java\tscript:alert(1)",
  "\u0001https://example.test",
  "https://example.test/\u0000",
]

describe("site banner model", () => {
  it("parses tolerantly: no list or no text yields nothing", () => {
    expect(parseBanners(null)).toEqual([])
    expect(parseBanners({})).toEqual([])
    expect(parseBanners([{ ID: "x" }, { ID: "y", Text: "" }, banner()])).toEqual([banner()])
  })

  it("accepts in-app paths and http(s) links only", () => {
    expect(bannerHref("/status")).toBe("/status")
    expect(bannerHref("https://example.com/a")).toBe("https://example.com/a")
    expect(bannerHref("http://example.com")).toBe("http://example.com")
    for (const bad of ["javascript:alert(1)", "//evil.example", "data:text/html,x", "ftp://x", "", undefined, "/\\evil.example"]) {
      expect(bannerHref(bad)).toBeNull()
    }
  })

  it("orders critical before warning before info, keeping server order inside a level", () => {
    const ids = sortBanners([banner({ ID: "i1" }), banner({ ID: "w", Level: "warning" }), banner({ ID: "c", Level: "critical" }), banner({ ID: "i2" })]).map((b) => b.ID)
    expect(ids).toEqual(["c", "w", "i1", "i2"])
  })

  it("a personal banner with only a Title shows the Title; other kinds without text are dropped", () => {
    const parsed = parseBanners([
      { ID: "p1", Kind: "personal", Title: "Лише заголовок", Text: "" },
      { ID: "p2", Kind: "personal", Title: "", Text: "" },
      { ID: "s1", Kind: "site", Title: "Title", Text: "" },
      { ID: "p3", Kind: "personal", Title: "T", Text: "Body" },
    ])
    expect(parsed.map((item) => [item.ID, item.Text])).toEqual([["p1", "Лише заголовок"], ["p3", "Body"]])
  })

  it("dismiss persists under ID and Version; an edited banner reappears", () => {
    const storage = memoryStorage()
    expect(isDismissed(banner(), storage)).toBe(false)
    rememberDismissed(banner(), storage)
    expect([...storage.map.keys()].some((key) => key.endsWith("b1_1"))).toBe(true)
    expect(isDismissed(banner(), storage)).toBe(true)
    expect(isDismissed(banner({ Version: 2 }), storage)).toBe(false)
  })

  it("a non-dismissible banner is never hidden by stored state", () => {
    const storage = memoryStorage()
    rememberDismissed(banner(), storage)
    expect(isDismissed(banner({ Dismissible: false }), storage)).toBe(false)
  })

  it("storage failures do not throw", () => {
    expect(() => rememberDismissed(banner(), brokenStorage)).not.toThrow()
    expect(isDismissed(banner(), brokenStorage)).toBe(false)
    expect(isDismissed(banner(), null)).toBe(false)
    expect(() => rememberDismissed(banner(), null)).not.toThrow()
  })
})


it("a personal banner has its English text in the English interface, else the text as written", () => {
  const [both, titled, plain] = parseBanners([banner({ ID: "a", Kind: "personal", Text: "Лист", TextEn: "Letter" }), banner({ ID: "b", Kind: "personal", Text: "", Title: "Заявка", TitleEn: "Request" }), banner({ ID: "c" })])
  expect([bannerText(both, true), bannerText(both, false)]).toEqual(["Letter", "Лист"])
  expect([bannerText(titled, true), bannerText(titled, false)]).toEqual(["Request", "Заявка"])
  expect(bannerText(plain, true)).toBe("Планові роботи")
})

describe("banner links", () => {
  it.each(GOOD_LINKS)("keeps %j", (link) => {
    expect(bannerHref(link)).toBe(link)
  })

  it.each(BAD_LINKS)("drops %j", (link) => {
    expect(bannerHref(link)).toBeNull()
  })
})
