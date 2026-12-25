import { describe, expect, it } from "vitest"
import { ApiError } from "@/api/client"
import { draftSchema, emptyDraft, toSaveDraftInput } from "@/lib/exerciseSchemas"
import { mergePendingDraft } from "@/lib/exercisePendingBuffer"
import { serverFieldTargets } from "@/lib/editor/serverErrorTarget"
import { positionForDraftIssue } from "@/lib/exerciseErrorNavigation"
import type { EditorPosition } from "@/lib/editorPosition"

const story = (text: string) => ({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text }] }] } })
const draft = (narrative: { Cover: string; Story: Record<string, unknown> | null }) => ({ ...emptyDraft(), Narrative: { Files: [], ...narrative } })

describe("the module's cover and story in the draft", () => {
  it("keeps the server's when a buffer written before them is restored", () => {
    const server = draft({ Cover: "c1", Story: story("kept") })
    const old = emptyDraft()
    delete old.Narrative
    expect(mergePendingDraft(server, old).Narrative).toEqual(server.Narrative)
    expect(toSaveDraftInput(old)).not.toHaveProperty("Narrative")
  })

  it("restores what the buffer holds, a removal included", () => {
    expect(mergePendingDraft(draft({ Cover: "c1", Story: story("old") }), draft({ Cover: "", Story: null })).Narrative).toEqual({ Cover: "", Story: null, Files: [] })
  })

  it("keeps the server's files when a buffer written before them is restored", () => {
    const server = { ...emptyDraft(), Narrative: { Cover: "", Story: null, Files: [{ FileID: "f1", Name: "map.pdf" }] } }
    const old = { ...emptyDraft(), Narrative: { Cover: "c1", Story: null } } as never
    expect(mergePendingDraft(server, old).Narrative).toEqual({ Cover: "c1", Story: null, Files: [{ FileID: "f1", Name: "map.pdf" }] })
  })

  it("refuses a story over 64 KiB at its field", () => {
    const issues = draftSchema.safeParse(draft({ Cover: "", Story: story("x".repeat(70_000)) })).error?.issues ?? []
    expect(issues.map((issue) => issue.path.join("."))).toContain("Narrative.Story")
  })

  it("places a text that is not a document of the editor on its field", () => {
    const task = { Key: "a", Name: "A" }
    const form = { Variants: [{ LinkedTo: "", Tasks: [task] }] } as never
    const at = (field: string, named: boolean) => serverFieldTargets(new ApiError(400, { Status: { Code: 23546, Context: { field, ...(named ? { task: "a", variant: 1 } : {}) } } }), form)
    expect(at("story", false)).toEqual([["Narrative", "Story"]])
    expect(at("description", true)).toEqual([["Variants", 0, "Tasks", 0, "Description"]])
    expect(at("hints[2].text", true)).toEqual([["Variants", 0, "Tasks", 0, "Hints", 1, "Text"]])
    expect(at("content[1].doc", true)).toEqual([["Variants", 0, "Tasks", 0, "Content", 0, "Doc"]])
  })

  it("places the server's error on the story or the cover", () => {
    for (const [field, path] of [["story", "Story"], ["cover", "Cover"]]) {
      const error = new ApiError(400, { Status: { Code: 23540, Context: { field } } })
      expect(serverFieldTargets(error, emptyDraft())).toEqual([["Narrative", path]])
    }
    expect(positionForDraftIssue({ tab: "tasks" } as EditorPosition, emptyDraft(), ["Narrative", "Story"]).tab).toBe("general")
  })
})
