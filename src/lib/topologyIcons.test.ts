import { describe, expect, it } from "vitest"
import shared from "./topology-icons.json"
import { TOPOLOGY_ICONS, topologyIconFor } from "./topologyIcons"

const node = { ID: "d1", Type: "node" as const }

describe("the pictogram of a device", () => {
  it("is the chosen one, the machine's own for a new virtual machine, else the server", () => {
    expect(topologyIconFor(node, null)).toBe("host")
    expect(topologyIconFor({ ...node, Profile: "vm" }, null)).toBe("vm")
    expect(topologyIconFor({ ...node, Profile: "vm" }, { icons: { d1: "database" } })).toBe("database")
    expect(topologyIconFor(node, { icons: { d1: "switch-l3" } })).toBe("switch-l3")
    expect(topologyIconFor({ ...node, Profile: "vm" }, { icons: { d1: "load-balancer" } })).toBe("host")
  })
})

describe("the pictograms of the picker", () => {
  // topology-icons.json is the backend's list (npm run sync:icons): a document may name only these.
  it("are the ones the backend knows", () => {
    expect(Object.keys(TOPOLOGY_ICONS).sort()).toEqual([...shared].sort())
  })
})
