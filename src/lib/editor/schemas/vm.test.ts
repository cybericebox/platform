import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import { deviceToForm, emptyDevice, topologyToDTO, withProfile, type DeviceFormValues } from "./infra"
import { draftSchema, emptyDraft } from "@/lib/exerciseSchemas"
import { normalizeTopology } from "@/api/exercises/versions"

const vm = (overrides: Partial<DeviceFormValues> = {}): DeviceFormValues => ({ ...withProfile({ ...emptyDevice(), ID: "d1", Name: "win" }, "vm"), ...overrides })
const sent = (device: DeviceFormValues) => topologyToDTO({ Variables: [], Devices: [device], Connections: [], VisualRender: null }).Devices![0]
const issues = (device: DeviceFormValues) => {
  const draft = emptyDraft()
  draft.Variants[0].Topology.Devices = [device]
  const result = draftSchema.safeParse(draft)
  return result.success ? [] : result.error.issues.filter((issue) => issue.path[2] === "Topology").map((issue) => `${issue.path.slice(5).join(".")}: ${issue.message}`)
}

describe("a virtual machine on the wire", () => {
  it("sends only what differs from the defaults, and the screen without a port", () => {
    expect(sent(vm())).not.toHaveProperty("VM")
    expect(sent(vm({ System: "windows", VM: { Firmware: "uefi", DiskSizeGiB: "40", ClipboardAgent: true }, Access: [{ Kind: "vnc", Port: "", Protocol: "http", Command: "", User: "" }] })))
      .toMatchObject({ Profile: "vm", System: "windows", VM: { Firmware: "uefi", DiskSizeGiB: 40, ClipboardAgent: true }, Access: [{ Kind: "vnc" }] })
    expect(sent(vm({ Access: [{ Kind: "vnc", Port: "", Protocol: "http", Command: "", User: "" }] })).Access![0]).toEqual({ Kind: "vnc" })
  })

  it("sends no machine settings for a container that was one", () => {
    const back = withProfile(vm({ System: "windows", ResourcePreset: "vm-large", VM: { Firmware: "uefi", DiskSizeGiB: "40", ClipboardAgent: false }, Access: [{ Kind: "vnc", Port: "", Protocol: "http", Command: "", User: "" }] }), "container")
    expect(back).toMatchObject({ Access: [], System: "linux", ResourcePreset: "" })
    expect(sent(back)).not.toHaveProperty("VM")
  })

  // Hardware has no control in the form, so a kept «compatible» would be refused with nothing to change it by.
  it("leaves no virtual-machine hardware on a container that was one", () => {
    const back = withProfile(vm({ Hardware: "compatible" }), "container")
    expect(back.Hardware).toBe("fast")
    expect(issues(back).filter((issue) => issue.includes("vmOnly"))).toEqual([])
  })

  it("reads the stored settings back", () => {
    const stored = normalizeTopology({ Devices: [{ ID: "d1", Name: "win", Type: "node", Profile: "vm", VM: { Firmware: "uefi", DiskSizeGiB: 64 } }] } as never)
    expect(deviceToForm(stored.Devices[0]).VM).toEqual({ Firmware: "uefi", DiskSizeGiB: "64", ClipboardAgent: false })
  })

  it("refuses a wrong disk, too many interfaces and a script Windows would not get", () => {
    expect(issues(vm({ VM: { Firmware: "bios", DiskSizeGiB: "2000", ClipboardAgent: false } }))).toContain("VM.DiskSizeGiB: ed.c.val.diskSize")
    const nine = Array.from({ length: 9 }, (_, n) => ({ ...emptyDevice().Interfaces[0], Name: `eth${n}` }))
    expect(issues(vm({ Interfaces: nine }))).toContain("Interfaces: ed.c.val.vmInterfaces")
    expect(issues(vm({ System: "windows", Bootstrap: { ...emptyDevice().Bootstrap, Script: "x" } }))).toContain("Bootstrap.Script: ed.c.val.windowsBootstrap")
  })
})
