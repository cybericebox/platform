import { describe, expect, it, vi } from "vitest"

vi.unmock("@ui/i18n/shortWords")
const { glue, unglue } = await import("@ui/i18n/shortWords")

const shown = (text: string) => glue(text).replaceAll("\u00A0", "~")

describe("glue", () => {
  it.each([
    ["Ви вийдете на всіх сайтах платформи в цьому браузері.", "Ви вийдете на~всіх сайтах платформи в~цьому браузері."],
    ["І не передавайте це (у чат)", "І~не~передавайте це (у~чат)"],
    ["і не в чат", "і~не~в~чат"],
    ["Якщо б це було", "Якщо~б це було"],
    ["Запит до {name} із {count}", "Запит до~{name} із~{count}"],
    ["Sign in to a team of your own", "Sign in~to~a~team of~your own"],
  ])("keeps a short word with the next one: %s", (text, expected) => expect(shown(text)).toBe(expected))

  it.each([
    ["Воно діє 5 хвилин.", "Воно діє 5~хвилин."],
    ["до {size} ГіБ", "до~{size}~ГіБ"],
    ["100 % і 20 с", "100~% і~20~с"],
    ["Up to 10 GB, 5 minutes", "Up to~10~GB, 5~minutes"],
  ])("keeps a unit with its number: %s", (text, expected) => expect(shown(text)).toBe(expected))

  it.each(["будь-що інше", "docker save -o image.tar", "https://example.com/a/b", "admin.nav.a", "в — це", "з'єднання є"])("leaves %s as it is", (text) => expect(glue(text)).toBe(text))

  it("leaves code inside a message as it is typed", () => {
    expect(shown("Виконайте `cp a b` на сервері")).toBe("Виконайте `cp a b` на~сервері")
    expect(shown("<code>ls a b</code> в теці")).toBe("<code>ls a b</code> в~теці")
  })

  it("is undone by unglue, and only where it glues", () => {
    const text = "І не в чат, якщо б до 5 хвилин"
    expect(unglue(glue(text))).toBe(text)
    expect(unglue("Cyber\u00A0ICE\u00A0Box")).toBe("Cyber\u00A0ICE\u00A0Box")
  })
})
