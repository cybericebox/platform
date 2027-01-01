import { render } from "@testing-library/react"
import { expect, it } from "vitest"
import { DeadLinkPicture } from "./StatePicture"

it("is a chain of six links torn in the middle: two halves that fade outwards, one of them open, and the strokes of the break", () => {
  const { container } = render(<DeadLinkPicture />)
  const halves = [...container.querySelectorAll(".chain")]
  expect(halves).toHaveLength(2)
  for (const half of halves) expect(half.querySelectorAll("g > path.body")).toHaveLength(3)
  // the near side of every link seen from its edge lies over its neighbours
  expect(halves.map((half) => half.querySelectorAll("g > svg").length)).toEqual([2, 1])
  expect(container.querySelectorAll(".sparks path.red")).toHaveLength(2)
  expect(container.querySelector("[data-state-picture=deadlink]")?.getAttribute("aria-hidden")).toBe("true")
})
