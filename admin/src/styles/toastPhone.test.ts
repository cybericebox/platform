import {readFileSync} from "node:fs"
import {join} from "node:path"
import {describe, expect, it} from "vitest"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

// A phone: messages stand at the foot, so they never cover a dialog's title; every site takes the one rule.
describe("toasts on a phone", () => {
    it("is one shared rule, loaded by every site", () => {
        expect(read("../ui/styles/toast-phone.css")).toContain(".ib-toasts { top: auto;")
        for (const file of ["src/app/globals.css", "../exercises/src/app/globals.css", "../id/src/app/globals.css", "../event/src/app/siteStyles.ts"]) expect(read(file), file).toContain("ui/styles/toast-phone.css")
        for (const file of ["src/components/ui/toast.tsx", "../exercises/src/components/ui/toast.tsx", "../ui/src/id/toast.tsx"]) expect(read(file), file).toContain('className="ib-toasts ')
    })
})
