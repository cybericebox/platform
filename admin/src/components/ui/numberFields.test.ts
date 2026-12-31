import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "../../../..")
const SITES = ["admin/src", "exercises/src", "id/src", "event/src", "ui/src"]

// Not numbers to step through: one-time codes, the parts of a date field, and what a participant answers with.
const NOT_NUMBERS = [
  "id/src/", "ui/src/ds/time-picker.tsx", "ui/src/ds/date-time-picker.tsx", "ui/src/controls/date-time-picker.tsx",
  "event/src/components/event/forms/RequirementQuestions.tsx", "event/src/components/event/ParticipantFormFields.tsx",
  "event/src/components/event/TeamFieldsInputs.tsx", "event/src/components/event/participation/AnswersCard.tsx",
]

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : []
})

describe("number fields and lists", () => {
  it("are the shared one on every site", () => {
    const own = SITES.flatMap((site) => files(join(ROOT, site))).map((path) => relative(ROOT, path))
      .filter((path) => path !== "ui/src/controls/number-field.tsx" && !NOT_NUMBERS.some((skip) => path.startsWith(skip)))
      .filter((path) => /type=(\{)?["']number["']|inputMode=(\{)?["'](numeric|decimal)["']/.test(readFileSync(join(ROOT, path), "utf8")))
    expect(own).toEqual([])
  })

  it("draws no list of the browser: every list is ours", () => {
    const own = SITES.flatMap((site) => files(join(ROOT, site))).filter((path) => /<select[\s>]/.test(readFileSync(path, "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""))).map((path) => relative(ROOT, path))
    expect(own).toEqual([])
  })
})
