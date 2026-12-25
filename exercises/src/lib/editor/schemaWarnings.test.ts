import { describe, expect, it } from "vitest"
import type { TopologyFormValues } from "@/lib/exerciseSchemas"
import { dhcpUnserved, platformRangeOf, layoutProblems, withoutLayoutEntry } from "./schemaWarnings"

const WEB = "0192f0a0-0000-7000-8000-000000000001"
const GONE = "0192f0a0-0000-7000-8000-000000000002"
const device = (ID: string, Name: string, Type: string, more: Record<string, unknown> = {}) =>
  ({ ID, Name, Type, DHCP: false, Interfaces: [{ Name: "eth0" }], ConsolePorts: [], SerialPorts: [], ...more }) as unknown as TopologyFormValues["Devices"][number]
const cable = (a: string, b: string) => ({ Endpoints: [{ Kind: "device", DeviceID: a, Interface: "eth0" }, { Kind: "device", DeviceID: b, Interface: "eth0" }] }) as unknown as TopologyFormValues["Connections"][number]

describe("an address typed by hand", () => {
  it("is warned about inside the standard range when the laboratories say none", () => {
    for (const address of ["10.128.0.1/24", "10.200.3.4", "10.255.255.254/30"]) expect(platformRangeOf(address), address).toBe("10.128.0.0/9")
    for (const address of ["10.127.255.255/24", "10.0.0.2/24", "192.168.1.2/24", "", "10.200", "10.300.0.1"]) expect(platformRangeOf(address), address).toBeNull()
  })
  it("is judged by the range the laboratory reports", () => {
    expect(platformRangeOf("172.20.0.5/24", ["172.16.0.0/12"])).toBe("172.16.0.0/12")
    expect(platformRangeOf("10.200.3.4", ["172.16.0.0/12"])).toBeNull()
  })
})

describe("DHCP without a server", () => {
  const devices = [device("web", "web", "node"), device("out", "out", "internet_gateway")]
  it("is said for a cabled interface whose network has no gateway serving it", () => {
    expect(dhcpUnserved({ Devices: devices, Connections: [cable("web", "out")] }, "web", "eth0")).toBe(true)
    expect(dhcpUnserved({ Devices: [devices[0], device("out", "out", "internet_gateway", { DHCP: true })], Connections: [cable("web", "out")] }, "web", "eth0")).toBe(false)
  })
  it("says nothing before the interface is cabled", () => {
    expect(dhcpUnserved({ Devices: devices, Connections: [] }, "web", "eth0")).toBe(false)
  })
})

describe("names the picture of the schema has no thing for", () => {
  const devices = [device(WEB, "web", "node")]
  const visual = {
    version: 1,
    icons: { [WEB]: "no-such-icon" },
    positions: { ghost: { x: 0, y: 0 }, [GONE]: { x: 0, y: 0 }, [WEB]: { x: 0, y: 0 } },
    portLabelOffsets: { [JSON.stringify([WEB, "eth9"])]: { x: 0, y: 0 }, [JSON.stringify([WEB, "eth0"])]: { x: 0, y: 0 } },
  }
  it("lists them and leaves out what a removed device left", () => {
    expect(layoutProblems(devices, visual).map(({ section, device: name, port, icon }) => [section, name, port ?? icon ?? ""])).toEqual([
      ["icons", "web", "no-such-icon"], ["positions", "ghost", ""], ["portLabelOffsets", "web", "eth9"],
    ])
  })
  it("removes one entry at a time", () => {
    const ghost = layoutProblems(devices, visual)[1]
    expect(Object.keys(withoutLayoutEntry(visual, ghost).positions as object)).toEqual([WEB, GONE])
  })
})
