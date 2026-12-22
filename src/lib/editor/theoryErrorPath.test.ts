import { describe, expect, it } from "vitest"
import { taskFieldPath } from "./serverFieldPath"

describe("server fields of theory and the new answers", () => {
  it("puts each error beside the control that holds the value", () => {
    expect(taskFieldPath("content[2].file")).toEqual(["Content", 1, "FileID"])
    expect(taskFieldPath("content[2].name")).toEqual(["Content", 1, "FileID"])
    expect(taskFieldPath("content[1].video_id")).toEqual(["Content", 0, "Url"])
    expect(taskFieldPath("check.answer.options[2]")).toEqual(["Check", "Answer", "Options", 1, "Text"])
    expect(taskFieldPath("check.answer.pairs[1]")).toEqual(["Check", "Answer", "Pairs", 0, "Left"])
    expect(taskFieldPath("check.answer.distractors[1]")).toEqual(["Check", "Answer", "Distractors", 0, "Text"])
    expect(taskFieldPath("check.answer.accept")).toEqual(["Check", "Answer", "Accept"])
    expect(taskFieldPath("check.answer.pattern")).toEqual(["Check", "Answer", "Pattern"])
  })
})
