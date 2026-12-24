import { describe, expect, it } from "vitest"
import type { DeployStatus } from "@/api/exercises/deploy"
import type { NormalizedTopology } from "@/api/exercises/versions"
import { accessId, labAccess, layoutsFor } from "./windows"

const node = (name: string, access: unknown[], extra: Record<string, unknown> = {}) => ({ ID: name, Name: name, Type: "node", Profile: "container", Access: access, ...extra })
const topology = (...devices: unknown[]) => ({ Devices: devices, Connections: [], Variables: [] }) as unknown as NormalizedTopology
const status = (extra: Partial<DeployStatus>): DeployStatus => ({ Phase: "Ready", Ready: true, Gateways: [], ...extra }) as DeployStatus
const ready = (...names: string[]) => names.map((Name) => ({ Name, Ready: true }))

describe("labAccess", () => {
  it("lists every way in by the order of the schema: screen, terminal, then web pages; gateways have none", () => {
    const win = node("win", [{ Kind: "http", Port: "80" }, { Kind: "terminal" }, { Kind: "vnc" }], { Profile: "vm" })
    const srv = node("srv", [{ Kind: "terminal" }])
    const gateway = { ID: "g", Name: "attack", Type: "vpn_gateway", Access: [] }
    const list = labAccess(topology(win, gateway, srv), status({ Devices: ready("win", "srv") }))
    expect(list.map((item) => item.id)).toEqual([accessId("vnc", "win"), accessId("terminal", "win"), accessId("http", "win", 80), accessId("terminal", "srv")])
  })

  it("takes the web ports from the status before the declared ones, each once", () => {
    const srv = node("srv", [{ Kind: "http", Port: "80" }])
    const live = status({ Devices: ready("srv"), Access: [{ Device: "srv", Port: 8080, Protocol: "http" }, { Device: "srv", Port: 8080, Protocol: "http" }, { Device: "other", Port: 9, Protocol: "http" }] as never })
    expect(labAccess(topology(srv), live).map((item) => [item.port, item.ready])).toEqual([[8080, true]])
    // With nothing from the lab the declared port is listed, and cannot be opened yet.
    expect(labAccess(topology(srv), status({ Devices: ready("srv") })).map((item) => [item.port, item.ready])).toEqual([[80, false]])
  })

  it("lists a device that is still starting as not ready", () => {
    const srv = node("srv", [{ Kind: "terminal" }, { Kind: "http", Port: "80" }])
    const starting = status({ Phase: "Provisioning", Ready: false, Devices: [{ Name: "srv", Ready: false }], Access: [{ Device: "srv", Port: 80, Protocol: "http" }] as never })
    expect(labAccess(topology(srv), starting).map((item) => item.ready)).toEqual([false, false])
    expect(labAccess(topology(srv), null).map((item) => item.ready)).toEqual([false, false])
  })
})

describe("layoutsFor", () => {
  it("offers the ways a number of windows share the space, the default first", () => {
    expect(layoutsFor(1, true)).toEqual(["cols"])
    expect(layoutsFor(2, true)).toEqual(["rows", "cols"])
    expect(layoutsFor(2, false)).toEqual(["cols", "rows"])
    expect(layoutsFor(3, true)).toEqual(["main", "rows", "cols"])
    expect(layoutsFor(3, false)).toEqual(["cols", "main", "rows"])
    expect(layoutsFor(4, true)).toEqual(["grid", "cols"])
  })
})
