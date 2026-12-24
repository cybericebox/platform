import { describe, expect, it } from "vitest"
import { llmDigest } from "./llm"
import { GUIDE_LOADERS, GUIDE_ORDER, GUIDE_SLUGS } from "./registry"

const textOf = (html: string) => html.replace(/<[^>]+>/g, " ")

describe("LLM digest", () => {
  it("covers every section of the guide", () => {
    for (const term of ["ТЕРМІНИ", "ЗАВДАННЯ", "ВІДПОВІДІ", "ПЕРЕВІРКА СТАНУ", "ПІДКАЗКИ", "ДОКУМЕНТ", "ОБРАЗИ", "АРХІВ", "ПУБЛІКАЦІЯ", "РЕКОМЕНДАЦІЇ", "НОТАТКИ", "ТОПОЛОГІЯ", "ПРАВИЛА ГЕНЕРАТОРА", "ПОМИЛКИ", "devices[]"]) {
      expect(llmDigest, term).toContain(term)
    }
    for (const term of ["cib-exercise/2.0", "cib-exercise/1.0", "narrative", "theory", "content", "embed", "accept", "pattern", "options", "pairs", "distractors", "check", "answer", "state", "bootstrap", "access", "requires", "template", "hints", "admin_note", "image", "reverse_connections"]) expect(llmDigest, term).toContain(term)
    for (const kind of ["file", "directory", "process", "port", "kernel_param", "request", "permission", "custom"]) expect(llmDigest, kind).toContain(kind)
  })

  it("lists the generator rules 1 to 17", () => {
    const rules = llmDigest.split("=== ПРАВИЛА ГЕНЕРАТОРА ===")[1].split("===")[0]
    for (let n = 1; n <= 17; n++) expect(rules, `rule ${n}`).toContain(`${n} `)
  })
})

// Terms and keys that must not appear anywhere in the guide: the old editor, the old keys and the wrong words.
const STALE = [
  /env_vars/, /device_flag_var/, /linked_device/, /\bexternal:/, /\bterminal:\s*(true|false)/, /cib-exercise\/1(?![.\d])/,
  /вкладк[аиу] «Варіанти»/i, /«Запуск»/, /Топологія/, /Зовнішній доступ/, /Передача прапора/,
]
// The terminology of the project: «захід», not «подія»; «завдання», not «задача» or «набір».
const WRONG_WORDS = [/задач\p{L}*/giu, /\bподі(?:я|ї|ю|єю)\b/giu, /\bнабір(?!\p{L})/giu, /адмінк\p{L}*/giu]

describe("guide content", () => {
  it("has a loader and a page for every slug", () => {
    expect(GUIDE_ORDER).toEqual(["index", ...GUIDE_SLUGS])
    expect(new Set(GUIDE_SLUGS).size).toBe(GUIDE_SLUGS.length)
    expect(Object.keys(GUIDE_LOADERS.uk).sort()).toEqual([...GUIDE_ORDER].sort())
    expect(Object.keys(GUIDE_LOADERS.en).sort()).toEqual([...GUIDE_ORDER].sort())
  })

  it.each(GUIDE_ORDER)("%s is not empty and has no stale keys or wrong words", async (slug) => {
    const { html, lead } = await GUIDE_LOADERS.uk[slug]()
    expect(lead.length).toBeGreaterThan(10)
    expect(html.length).toBeGreaterThan(200)
    const text = `${lead} ${textOf(html)}`
    for (const re of STALE) expect(text, `${slug}: ${re}`).not.toMatch(re)
    const hits = WRONG_WORDS.flatMap((re) => [...text.matchAll(re)].map((m) => m[0]))
    expect(hits, `wrong words in ${slug}`).toEqual([])
  })

  it.each(GUIDE_ORDER)("%s links only to existing guide pages", async (slug) => {
    const { html } = await GUIDE_LOADERS.uk[slug]()
    const known = new Set<string>(GUIDE_ORDER.map((s) => (s === "index" ? "/guide/" : `/guide/${s}/`)))
    for (const m of html.matchAll(/href="(\/guide\/[^"#]*)(#[^"]*)?"/g)) expect(known.has(m[1]), `${slug}: ${m[1]}`).toBe(true)
  })

  it("keeps the brand name unbroken", async () => {
    for (const slug of GUIDE_ORDER) {
      const { html } = await GUIDE_LOADERS.uk[slug]()
      expect(html, slug).not.toMatch(/Cyber ICE Box/)
    }
  })
})

describe("answer and state pages", () => {
  it("name all eight condition kinds and that events do not take it", async () => {
    const { html } = await GUIDE_LOADERS.uk.stan()
    for (const kind of ["Файл", "Каталог", "Процес", "Порт", "Параметр ядра", "Запит до сервісу", "Права доступу", "Команда"]) expect(html, kind).toContain(kind)
    expect(textOf(html)).toMatch(/[Нн]а заход\p{L}* /u)
    expect(html).toContain("nobody")
    expect(html).toContain("права root")
  })

  it("keeps the flag format and the delivery rule", async () => {
    const { html } = await GUIDE_LOADERS.uk.prapory()
    expect(html).toContain("ICE{...}")
    expect(html).toContain("Куди передається відповідь")
  })
})

// Long keys carry break opportunities.
const page = async (slug: keyof (typeof GUIDE_LOADERS)["uk"]) => (await GUIDE_LOADERS.uk[slug]()).html.replaceAll("<wbr>", "")

describe("the 2.0 model", () => {
  it("names the module's levels, the cover and the story", async () => {
    const html = await page("zavdannia")
    for (const term of ["Обкладинка", "Легенда", "versions[].narrative.cover", "versions[].narrative.story", "cib-exercise/2.0"]) expect(html, term).toContain(term)
  })

  it("describes theory with every block and its limits", async () => {
    const html = await page("pidzavdannia")
    for (const term of ['id="theory"', "type: text", "type: image", "type: video", "type: embed", "type: file", "до 5 МБ", "до 50 МБ", "До 100 блоків", "type: video", "subtitles"]) expect(html, term).toContain(term)
  })

  it("describes every kind of answer", async () => {
    const html = await page("prapory")
    for (const term of ["Прапор", "Короткий текст", "Одна відповідь", "Кілька відповідей", "Відповідність", "check.answer.accept", "check.answer.pattern", "check.answer.options", "check.answer.pairs", "check.answer.distractors"]) expect(html, term).toContain(term)
  })

  it("speaks of no solution texts and no human grading", async () => {
    for (const slug of GUIDE_ORDER) {
      const { html, lead } = await GUIDE_LOADERS.uk[slug]()
      expect(`${lead} ${textOf(html)}`, slug).not.toMatch(/пишуть розвʼязок|розвʼязок і коментарі|перевіряє людина|reviewed/i)
    }
    expect(llmDigest).not.toMatch(/розвʼязок для авторів|reviewed/)
  })
})

describe("device and archive pages", () => {
  it("describe the five device sections", async () => {
    const html = await page("prystroi")
    for (const section of ["Основне", "Мережа", "Ініціалізація", "Сервіс", "Доступ"]) expect(html, section).toContain(section)
    expect(html).toContain("/run/ready")
  })

  it("explains full replacement, password-less export and keeps the examples slot", async () => {
    const html = await page("arkhiv")
    expect(html).toContain("повністю замінює робочий вміст")
    expect(html).toContain("не публікує")
    expect(html).toContain("Експорт без пароля")
    expect(html).toContain("<div data-guide-examples></div>")
  })
})
