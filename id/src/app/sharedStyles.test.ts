import {readFileSync} from "node:fs"
import {join} from "node:path"
import {describe, expect, it} from "vitest"

// The shared components live outside this site: without the folder in the sources their classes are not generated.
describe("shared UI styles", () => {
    it("takes the classes of the shared components", () => {
        expect(readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8")).toContain("@source '../../../ui/src';")
    })
})
