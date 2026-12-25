import { describe, expect, it } from "vitest"
import { startOrderChoices, withoutStartAfter } from "./startOrder"

const node = (ID: string, ...StartAfter: string[]) => ({ ID, Type: "node", StartAfter })

describe("start order", () => {
  const devices = [node("web", "db"), node("db", "cache"), node("cache"), { ID: "sw", Type: "hub", StartAfter: [] }]
  it("offers other nodes only and blocks what would make a circle", () => {
    expect(startOrderChoices(devices, "cache").map(({ device, blocked }) => [device.ID, blocked])).toEqual([["web", "circle"], ["db", "circle"]])
    expect(startOrderChoices(devices, "web").map(({ device, blocked }) => [device.ID, blocked])).toEqual([["db", null], ["cache", null]])
  })
  it("takes no more than eight, the chosen ones stay free to remove", () => {
    const many = Array.from({ length: 10 }, (_, i) => node(`n${i}`))
    const all = [node("web", ...many.slice(0, 8).map((d) => d.ID)), ...many]
    expect(startOrderChoices(all, "web").map((choice) => choice.blocked)).toEqual([...Array(8).fill(null), "limit", "limit"])
  })
  it("forgets a removed device", () => {
    expect(withoutStartAfter(devices, "db")[0].StartAfter).toEqual([])
  })
})
