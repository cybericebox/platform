import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

// A block that takes the place of a section shows a picture when it is empty. The small tray icon
// (EmptyState compact or tray) is only for dropdowns, popovers, menus and narrow side blocks: a file gets
// into this list only when its block is one of those.
const SMALL_PLACES: string[] = [
  "components/audit/AuditUserFilter.tsx",
  "components/elevations/ElevationDetail.tsx",
  "components/errors/ErrorEmailPicker.tsx",
  "components/errors/ErrorNotifySettings.tsx",
  "components/events/EventManagersCard.tsx",
  "components/events/EventSourcePicker.tsx",
  "components/infrastructure/LabDetailDialogs.tsx",
  "components/infrastructure/LabLiveView.tsx",
  "components/infrastructure/MonitoringFacts.tsx",
  "components/notifications/LogsTab.tsx",
  "components/notifications/banners/EventPicker.tsx",
  "components/notifications/broadcast/UserPicker.tsx",
  "components/notifications/editor/TemplateVersions.tsx",
  "components/notifications/editor/VariablePickerMenu.tsx",
  "components/notifications/editor/VersionDiffDialog.tsx",
  "components/resources/ObservationFacts.tsx",
  "components/settings/MailFooterCard.tsx",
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
    for (const table of ["components/common/DsTable.tsx", "components/analytics/DataTable.tsx", "components/table/IndexTable.tsx", "app/users/page.tsx", "components/resources/ChangeRequestsTab.tsx"]) expect(usesTray(readFileSync(join(root, table), "utf8")), table).toBe(false)
  })
})
