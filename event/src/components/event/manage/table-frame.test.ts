import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

// A table's loading, empty and error states stand in the centre of its whole body. That layout lives in the
// shared frame only: no other file puts a state into a table cell of its own.
const FRAMES = ["components/event/manage/ManageTable.tsx", "components/event/manage/TableEmptyBody.tsx"]

const root = join(process.cwd(), "src")
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return sources(path)
  return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : []
})
const stateInCell = (source: string) => /<td\b[^>]*>\s*(<div\b[^>]*>\s*)*(\{[^}<]*)?<(EmptyState|LoadingArea|LoadError|EventLoading|EventLoadError)\b/.test(source)

describe("table states", () => {
  it("are laid out by the shared frame only", () => {
    const found = sources(root).filter((path) => stateInCell(readFileSync(path, "utf8"))).map((path) => relative(root, path).replaceAll("\\", "/"))
    expect(found.filter((path) => !FRAMES.includes(path))).toEqual([])
  })
})
