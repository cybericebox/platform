import { describe, expect, it } from "vitest"
import { runLimit } from "./runLimit"

describe("runLimit", () => {
  // The same cases as backend/internal/model/exercise/run_limit_test.go.
  it.each([
    [0, 480, 0], [-5, 480, 0], [1, 480, 15], [10, 480, 15], [11, 480, 20], [30, 480, 45], [39, 480, 60],
    [40, 480, 60], [41, 480, 75], [60, 480, 90], [70, 480, 105], [90, 480, 135], [400, 480, 480],
    [90, 120, 120], [90, 0, 135],
  ])("%i minutes under %i gives %i", (expected, max, want) => {
    expect(runLimit(expected, max)).toBe(want)
  })

  it.each([[40, 10, 40], [40, 11, 45], [40, 20, 90], [40, 50, 210], [10, 17, 20]])("%i minutes at factor %i gives %i", (expected, factor, want) => {
    expect(runLimit(expected, 0, factor)).toBe(want)
  })
})
