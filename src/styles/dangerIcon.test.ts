// Every bin and every X that removes a saved thing carries the one danger class.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const src = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8")

describe("danger icon buttons", () => {
    it("turn red on hover and keyboard focus, and the style is loaded", () => {
        expect(src("styles/danger-icon.css")).toMatch(/\.event-danger-icon\.event-danger-icon:is\(:hover,:focus-visible\)[^{]*\{[^}]*var\(--ib-danger-bg\)[^}]*var\(--ib-danger\)/)
        expect(src("app/siteStyles.ts")).toContain('@/styles/danger-icon.css')
    })

    it.each([
        "app/manage/surveys/page.tsx",
        "components/event/live/editor/LiveLogosEditor.tsx",
        "components/event/live/editor/LiveWidgetSettings.tsx",
        "components/event/manage/FormBlockCard.tsx",
        "components/event/manage/FormFieldControls.tsx",
        "components/event/manage/PageBlockEditor.tsx",
        "components/event/manage/broadcasts/BannersManager.tsx",
        "components/event/manage/exercises/PreviewSettingsPage.tsx",
        "components/event/manage/exercises/SetActions.tsx",
        "components/event/manage/notifications/editor/BlockEditor.tsx",
    ])("%s uses the class", (file) => {
        expect(src(file)).toContain("event-danger-icon")
    })
})
