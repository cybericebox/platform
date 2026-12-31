import { describe, expect, it } from "vitest"
import { joinItem, moveItem, removeItem, stepsOf, type StepItem } from "./steps"

/** "a +b c": b joins a. */
const items = (text: string): StepItem[] => text.split(" ").map((word) => ({ Key: word.replace("+", ""), Requires: [], WithPrevious: word.startsWith("+") }))
const shape = (list: StepItem[]) => list.map((item) => (item.WithPrevious ? "+" : "") + item.Key).join(" ")

describe("steps", () => {
  it("numbers the steps", () => {
    expect(stepsOf(items("a +b c +d +e f"))).toEqual([0, 0, 1, 1, 1, 2])
  })

  it.each([
    ["joins between two items of a step", "a b +c d", 0, 1, "b +a +c d"],
    ["opens its own step elsewhere", "a +b c d", 1, 2, "a c b d"],
    ["stays in its step when moved down in it", "a +b +c d", 1, 2, "a +c +b d"],
    ["opens the step when moved to its top", "a +b +c d", 2, 0, "c +a +b d"],
    ["leaves the step to the next one when its first item goes away", "a +b +c d", 0, 3, "b +c d a"],
  ])("a moved item %s", (_, before, from, to, after) => {
    expect(shape(moveItem(items(before), from, to))).toBe(after)
  })

  it("passes the step on when its first item is removed", () => {
    expect(shape(removeItem(items("a +b +c d"), 0))).toBe("b +c d")
    expect(shape(removeItem(items("a +b c"), 1))).toBe("a c")
  })

  it("joins and sets apart, and drops what a task of the same step was waiting for", () => {
    const list = items("a b c")
    list[1].Requires = ["a"]
    list[2].Requires = ["a"]
    const joined = joinItem(list, 1, true)
    expect(shape(joined)).toBe("a +b c")
    expect(joined.map((item) => item.Requires)).toEqual([[], [], ["a"]])
    expect(shape(joinItem(joined, 1, false))).toBe("a b c")
    expect(shape(joinItem(items("a b"), 0, true))).toBe("a b")
  })
})
