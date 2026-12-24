import { describe, expect, it } from "vitest"
import { guideTypography } from "./guideTypography"

const shown = (html: string) => guideTypography(html).replaceAll("\u00A0", "_")

describe("guideTypography", () => {
  it("keeps a dash with the word before it, also after a tag", () => {
    expect(shown("Варіант — це модуль")).toBe("Варіант_— це_модуль")
    expect(shown("<strong>Модуль</strong> — рівень")).toBe("<strong>Модуль</strong>_— рівень")
  })

  it("keeps short words with the word after them", () => {
    expect(shown("щоб і в ній було")).toBe("щоб і_в_ній було")
    expect(shown("(до 20 тегів)")).toBe("(до_20 тегів)")
  })

  it("keeps a short quoted name in one piece and lets a long one break", () => {
    expect(shown("кнопка «Імпортувати архів» праворуч")).toBe("кнопка «Імпортувати_архів» праворуч")
    expect(shown("press “Import an archive” now")).toBe("press “Import_an_archive” now")
    expect(shown("«Цей модуль більше ніхто ніколи не побачить»")).toContain("модуль більше")
  })

  it("leaves tags, code and code blocks alone", () => {
    const html = '<a href="/x/" title="a — b">на</a> <code>a — b</code><pre class="g-tree">у в — b</pre>'
    expect(guideTypography(html)).toBe(html)
  })
})
