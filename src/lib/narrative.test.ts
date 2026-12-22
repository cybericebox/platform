import { describe, expect, it } from "vitest"
import { ApiError } from "@/api/client"
import { draftSchema, emptyDraft, toSaveDraftInput } from "@/lib/exerciseSchemas"
import { mergePendingDraft } from "@/lib/exercisePendingBuffer"
import { serverFieldTargets } from "@/lib/editor/serverErrorTarget"
import { positionForDraftIssue } from "@/lib/exerciseErrorNavigation"
import type { EditorPosition } from "@/lib/editorPosition"

const story = (text: string) => ({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text }] }] } })
const draft = (narrative: { Cover: string; Story: Record<string, unknown> | null }) => ({ ...emptyDraft(), Narrative: narrative })

describe("the module's cover and story in the draft", () => {
  it("keeps the server's when a buffer written before them is restored", () => {
    const server = draft({ Cover: "c1", Story: story("kept") })
    const old = emptyDraft()
    delete old.Narrative
    expect(mergePendingDraft(server, old).Narrative).toEqual(server.Narrative)
    expect(toSaveDraftInput(old)).not.toHaveProperty("Narrative")
  })

  it("restores what the buffer holds, a removal included", () => {
    expect(mergePendingDraft(draft({ Cover: "c1", Story: story("old") }), draft({ Cover: "", Story: null })).Narrative).toEqual({ Cover: "", Story: null })
  })

  it("refuses a story over 64 KiB at its field", () => {
    const issues = draftSchema.safeParse(draft({ Cover: "", Story: story("x".repeat(70_000)) })).error?.issues ?? []
    expect(issues.map((issue) => issue.path.join("."))).toContain("Narrative.Story")
  })

  it("places the server's error on the story or the cover", () => {
    for (const [field, path] of [["story", "Story"], ["cover", "Cover"]]) {
      const error = new ApiError(400, { Status: { Code: 23540, Context: { field } } })
      expect(serverFieldTargets(error, emptyDraft())).toEqual([["Narrative", path]])
    }
    expect(positionForDraftIssue({ tab: "tasks" } as EditorPosition, emptyDraft(), ["Narrative", "Story"]).tab).toBe("general")
  })
})
