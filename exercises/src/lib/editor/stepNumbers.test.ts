import { describe, expect, it } from "vitest"
import { stepNumbers } from "@/lib/editor/steps"

describe("the numbers of a task list", () => {
  it("stand on the first task of a step only", () => {
    expect(stepNumbers([{}, {}, { WithPrevious: true }, { WithPrevious: true }, {}])).toEqual([1, 2, null, null, 3])
    expect(stepNumbers([{ WithPrevious: true }, {}])).toEqual([1, 2])
  })
})
