import { describe, expect, it } from "vitest"
import { bannerHref, bannerText, parseBanners } from "./siteBanners"

it("a personal banner has its English text in the English interface, else the text as written", () => {
  const [both, titled, plain] = parseBanners([
    { ID: "a", Kind: "personal", Text: "Лист", TextEn: "Letter" },
    { ID: "b", Kind: "personal", Text: "", Title: "Заявка", TitleEn: "Request" },
    { ID: "c", Text: "Планові роботи" },
  ])
  expect([bannerText(both, true), bannerText(both, false)]).toEqual(["Letter", "Лист"])
  expect([bannerText(titled, true), bannerText(titled, false)]).toEqual(["Request", "Заявка"])
  expect(bannerText(plain, true)).toBe("Планові роботи")
})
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


describe("banner links", () => {
  it.each(GOOD_LINKS)("keeps %j", (link) => {
    expect(bannerHref(link)).toBe(link)
  })

  it.each(BAD_LINKS)("drops %j", (link) => {
    expect(bannerHref(link)).toBeNull()
  })
})
