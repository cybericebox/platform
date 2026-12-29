// A stylesheet that does not parse takes the whole site down (every page answers 500), and no unit test or type check
// reads CSS: this one does.
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import postcss from "postcss"
import { describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "..", "..", "..")
const sheets = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.name === "node_modules" || entry.name.startsWith(".") ? []
        : entry.isDirectory() ? sheets(join(dir, entry.name)) : entry.name.endsWith(".css") ? [join(dir, entry.name)] : [])
const files = [...sheets(join(root, "event", "src")), ...sheets(join(root, "ui"))]

describe("every stylesheet of the site parses", () => {
    it("finds the stylesheets", () => expect(files.length).toBeGreaterThan(20))

    it.each(files.map((file) => [relative(root, file), file]))("%s", (_, file) => {
        const sheet = postcss.parse(readFileSync(file, "utf8"), { from: file })
        const broken: string[] = []
        // A selector list cut in the middle can still parse when another rule follows it.
        sheet.walkRules((rule) => { if (rule.selectors.some((selector) => !selector.trim() || /[>+~,]$/.test(selector.trim()))) broken.push(rule.selector) })
        expect(broken).toEqual([])
    })
})
