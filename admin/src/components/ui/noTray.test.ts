import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

// Empty states say what is missing with its own icon (ui/controls/empty-sign). The tray drawing must not come back.
const platform = join(process.cwd(), "..")
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return sources(path)
  return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
})
const TRAY = /M4\.5 5\.5h15|i-tray|\btray=|<Inbox(Icon)?\b[^>]*empty/i

describe("no tray icon in empty states", () => {
  const files = ["ui", "admin", "exercises", "event", "id"].flatMap((app) => sources(join(platform, app, "src")))

  it("is drawn by no file of any site", () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files.filter((path) => TRAY.test(readFileSync(path, "utf8"))).map((path) => relative(platform, path))).toEqual([])
  })

  it("is not what the shared empty states render", () => {
    for (const file of ["ui/src/controls/empty-state.tsx", "ui/src/ds/empty-state.tsx", "ui/src/controls/empty-sign.tsx"]) expect(readFileSync(join(platform, file), "utf8"), file).not.toMatch(/\bInbox\b|<svg[^>]*>\s*<path/)
  })
})
