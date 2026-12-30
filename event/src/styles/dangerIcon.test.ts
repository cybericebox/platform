// Every bin and every X that removes a saved thing carries the one danger class.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const src = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8")

describe("danger icon buttons", () => {
    it("turn red by the one shared class", () => {
        expect(src("../../ui/src/button/button.css")).toMatch(/\.ib-btn--danger-icon\.ib-btn--danger-icon:is\(:hover,:focus-visible\)[^{]*\{[^}]*var\(--ib-danger-bg\)[^}]*var\(--ib-danger\)/)
    })

    it.each([
        "components/event/live/editor/LiveLogosEditor.tsx",
        "components/event/live/editor/LiveWidgetSettings.tsx",
        "components/event/manage/forms/QuestionCard.tsx",
        "components/event/manage/FormFieldControls.tsx",
        "components/event/manage/PageBlockEditor.tsx",
        "components/event/manage/exercises/DemoModulesPage.tsx",
    ])("%s uses the class", (file) => {
        expect(src(file)).toContain("ib-btn--danger-icon")
    })
})
