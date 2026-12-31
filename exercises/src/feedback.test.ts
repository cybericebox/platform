// Every action answers (root AGENTS.md, «Feedback»). Each write of the site says here how it answers: a new one
// fails this test until it is listed, and a listed «answered» one fails when a place that calls it says nothing.
import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const words = (text: string) => text.trim().split(/\s+/)

// Answered by a toast: what was saved, sent, deleted or made.
const ANSWERED = words(`
  proposeExercise decideProposal withdrawProposal takeBackFromAllEvents publishDraft createCheckpoint restoreVersion cancelBooking
  giveModuleAccess changeModuleRole changeModuleShare takeModuleAccess setModuleAuthor requestElevation duplicateExercise
  deleteExercise archiveExercise unarchiveExercise bulkArchive bulkUnarchive destroyDeploy
  resetDeployDevice setDeployDeviceRescue
`)

// The editor of a module: its header says «Зберігаємо…» and «Збережено».
const DRAFT = words("saveDraft saveDraftKeepalive updateExercise updateExerciseKeepalive createExercise")

// The result is on the screen at once: the reservation, the upload with its progress, the check, the started run.
const SEEN = words(`
  createBooking previewArchiveImport commitArchiveImport startImport createExport uploadImage
  uploadExerciseAttachment checkAnswer checkImages deployVariant openDeployLink runDeployChecks checkDeployFlag
  checkDeployChoice uploadInChunks
`)

// Not a change of anything: a question asked by POST, and a helper of the upload.
const NOTHING = words(`
  getImageServices isTransient
`)

const root = join(__dirname)
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return files(path)
  return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [relative(root, path)] : []
})
const sources = new Map(files(root).map((path) => [path, readFileSync(join(root, path), "utf8")]))

const writes = [...sources].filter(([path]) => path.startsWith("api/exercises/")).flatMap(([, source]) =>
  source.split(/^(?=export )/m).flatMap((block) => {
    const name = /^export (?:async )?function (\w+)/.exec(block)?.[1]
    return name && /\bapi(?:Post|Put|Patch|Delete|Keepalive)\b|method: "(?:POST|PUT|PATCH|DELETE)"/.test(block) ? [name] : []
  }))

const answers = (source: string) => /\b(savedToast|downloadedToast|toast\.success)\(/.test(source)

describe("every write of the catalogue answers", () => {
  it("knows every write of the api", () => {
    const listed = new Set([...ANSWERED, ...DRAFT, ...SEEN, ...NOTHING])
    expect(writes.filter((name) => !listed.has(name))).toEqual([])
  })

  it.each(ANSWERED)("%s", (name) => {
    const callers = [...sources].filter(([path, source]) => !path.startsWith("api/") && new RegExp(`import[^"']*\\b${name}\\b`).test(source))
    expect(callers.length).toBeGreaterThan(0)
    // bulk calls go through one runner and lab stops have an automatic twin: one answering caller is enough for those
    if (name === "destroyDeploy") expect(callers.filter(([path]) => path.endsWith(".tsx")).every(([, source]) => answers(source))).toBe(true)
    else expect(callers.filter(([, source]) => !answers(source)).map(([path]) => path)).toEqual([])
  })
})
