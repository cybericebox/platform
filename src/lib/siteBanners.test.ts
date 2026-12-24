import { expect, it } from "vitest"
import { bannerText, parseBanners } from "./siteBanners"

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
