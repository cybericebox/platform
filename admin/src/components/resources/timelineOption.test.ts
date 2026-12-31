import { describe, expect, it } from "vitest"
import { readChartTheme } from "@/components/analytics/chartTheme"
import type { TimelineModel } from "@/lib/resourceCalendar"
import { timelineOption } from "./timelineOption"

const bar = { from: 0, to: 10, y0: 0, y1: 100, label: "A long reservation name", covered: true, kind: "event" }
const model = { from: 0, to: 100, top: 100, pool: 0, capacity: null, conflicts: [], bars: [bar] } as unknown as TimelineModel

// The plot is `width` pixels wide: a longer range draws the same reservation narrower.
function draw(width: number) {
  const option = timelineOption(model, "cpu", readChartTheme(), { capacity: "", pool: "", conflict: "", format: String, tooltip: () => "" })
  const series = (option.series as { name?: string; renderItem?: (params: unknown, api: unknown) => { textContent?: unknown } }[]).find((item) => item.name === "reservations")!
  return series.renderItem!({}, { value: () => 0, coord: ([x, y]: number[]) => [(x / 100) * width, 200 - y] })
}

describe("timelineOption", () => {
  it("takes the name away from a bar that became too narrow for it on a redraw", () => {
    expect(draw(4000).textContent).toBeTruthy()
    expect(draw(100).textContent).toBe(false)
  })
})
