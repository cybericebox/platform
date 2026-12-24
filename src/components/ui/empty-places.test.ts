import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

// A block that takes the place of a section shows a picture when it is empty. The small tray icon
// (EmptyState compact or tray) is only for dropdowns, popovers, menus and narrow side blocks: a file gets
// into this list only when its block is one of those.
const SMALL_PLACES: string[] = [
  "app/manage/results/page.tsx",
  "app/manage/surveys/page.tsx",
  "components/event/challenges/ChallengeModal.tsx",
  "components/event/challenges/ChallengeSolvesTab.tsx",
  "components/event/live/LiveBlocks.tsx",
  "components/event/live/LiveCanvas.tsx",
  "components/event/live/LiveParts.tsx",
  "components/event/live/editor/LiveEditor.tsx",
  "components/event/live/editor/LiveLogosEditor.tsx",
  "components/event/manage/ExtraFieldsEditor.tsx",
  "components/event/manage/FieldColumns.tsx",
  "components/event/manage/StageTeams.tsx",
  "components/event/manage/StandDetailDialog.tsx",
  "components/event/manage/TableFilters.tsx",
  "components/event/manage/broadcasts/AudiencePicker.tsx",
  "components/event/manage/broadcasts/BroadcastMessageFields.tsx",
  "components/event/manage/exercises/ExerciseAttachments.tsx",
  "components/event/manage/exercises/PreviewTaskPicker.tsx",
  "components/event/manage/fairplay/CaseDialog.tsx",
  "components/event/manage/notifications/TemplateVersions.tsx",
  "components/event/manage/notifications/editor/VariablePickerMenu.tsx",
  "components/event/manage/resources/ResourceObservationFacts.tsx",
  "components/user-menus/site.tsx",
]

const root = join(process.cwd(), "src")
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return sources(path)
  return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : []
})
const usesTray = (source: string) => /<EmptyState\s[^>]*?\b(compact|tray)\b/.test(source)

describe("the tray icon stays in small places", () => {
  const found = sources(root).filter((path) => usesTray(readFileSync(path, "utf8"))).map((path) => relative(root, path).replaceAll("\\", "/")).sort()

  it("is used by no other file than the listed small places", () => {
    expect(found).toEqual([...SMALL_PLACES].sort())
  })

  it("is never what a table draws", () => {
    for (const table of ["components/event/manage/ManageTable.tsx", "components/event/manage/TableEmptyBody.tsx", "components/event/manage/analytics/AnalyticsChart.tsx"]) expect(usesTray(readFileSync(join(root, table), "utf8")), table).toBe(false)
  })
})
