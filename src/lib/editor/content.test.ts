import { describe, expect, it } from "vitest"
import { contentToDTO, contentToForm, parseVideoLink } from "./content"
import { emptyAnswer, emptyTask, taskToDTO, taskToForm } from "./schemas/task"

describe("video links", () => {
  it("takes the provider and the video from the usual links, nothing else", () => {
    for (const link of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", "youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]) {
      expect(parseVideoLink(link)).toEqual({ Provider: "youtube", VideoID: "dQw4w9WgXcQ" })
    }
    expect(parseVideoLink("https://vimeo.com/76979871")).toEqual({ Provider: "vimeo", VideoID: "76979871" })
    for (const link of ["https://example.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", "https://youtu.be/short", "https://vimeo.com/12345"]) {
      expect(parseVideoLink(link)).toBeNull()
    }
  })

  it("keeps a block through the form", () => {
    const dto = { Type: "embed" as const, Provider: "youtube" as const, VideoID: "dQw4w9WgXcQ", Title: "Lecture" }
    expect(contentToDTO(contentToForm(dto, 0))).toEqual(dto)
  })

  it("sends the file name of a picture and a film: the server refuses a stored file without one", () => {
    for (const dto of [{ Type: "image" as const, FileID: "f1", Name: "arp.png", Alt: "ARP" }, { Type: "video" as const, FileID: "f2", Name: "clip.mp4" }]) {
      expect(contentToDTO(contentToForm(dto, 0))).toEqual(dto)
    }
  })
})

describe("the wire of the new kinds", () => {
  const form = (patch: Partial<ReturnType<typeof emptyAnswer>>) => ({ ...emptyTask("task_1"), Name: "Name", Check: { ...emptyTask().Check, Answer: { ...emptyAnswer(patch.Type ?? "text"), ...patch } } })
  const round = (task: ReturnType<typeof emptyTask>) => taskToDTO(taskToForm({ ...taskToDTO(task), Name: task.Name, ID: "", Key: "task_1", Description: null, Difficulty: "easy", Requires: [], Attachments: [], Placeholders: [], Hints: [], Check: taskToDTO(task).Check ?? {} }, 0, 0))

  it("sends a theory task without a difficulty or a check", () => {
    expect(taskToDTO({ ...emptyTask("task_1", "theory"), Name: "ARP" })).toEqual({ Key: "task_1", Name: "ARP", Kind: "theory", Attachments: [] })
  })

  it("keeps options, pairs, spellings and the check by a person", () => {
    for (const patch of [
      { Type: "many" as const, Options: [{ ID: "o1", Text: "a", Correct: true }, { ID: "o2", Text: "b", Correct: false }] },
      { Type: "match" as const, Pairs: [{ LeftID: "l1", Left: "22", RightID: "r1", Right: "SSH" }], Distractors: [{ ID: "d1", Text: "FTP" }] },
      { Type: "text" as const, Mode: "accept" as const, Accept: ["ARP"], Pattern: "arp", IgnoreCase: true },
      { Type: "text" as const, Reviewed: true, AutoAccept: true, InputHint: "report" },
    ]) {
      const task = form(patch)
      expect(round(task).Check).toEqual(taskToDTO(task).Check)
    }
    expect(taskToDTO(form({ Type: "text", Reviewed: true })).Check).toEqual({ Reviewed: {} })
  })
})
