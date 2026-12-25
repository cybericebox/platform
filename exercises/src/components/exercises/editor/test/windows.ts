import type { DeployStatus } from "@/api/exercises/deploy"
import type { NormalizedDevice, NormalizedTopology } from "@/api/exercises/versions"
import { hasConsole, stageFor } from "@/lib/testLab"

/** The ways into a device from outside the lab: its web page, its terminal, the screen of a virtual machine. There is no other. */
export type WindowKind = "http" | "terminal" | "vnc"

/** One way into one device: a button of the access bar, and the window it opens. */
export type LabAccess = { id: string; device: string; kind: WindowKind; /** The web port; 0 for a terminal and a screen. */ port: number; ready: boolean }

/** As many as fit on one screen and stay usable. */
export const MAX_WINDOWS = 4

export type WindowLayout = "cols" | "rows" | "main" | "grid"

/** How a number of windows can share the space evenly; the first is taken when the person has chosen nothing. */
export function layoutsFor(count: number, beside: boolean): WindowLayout[] {
  if (count === 2) return beside ? ["rows", "cols"] : ["cols", "rows"]
  if (count === 3) return beside ? ["main", "rows", "cols"] : ["cols", "main", "rows"]
  if (count >= 4) return ["grid", "cols"]
  return ["cols"]
}

export const accessId = (kind: WindowKind, device: string, port = 0) => `${kind}:${device}:${kind === "http" ? port : 0}`

export const hasScreen = (device: NormalizedDevice) => device.Profile === "vm" && device.Access.some((entry) => entry.Kind === "vnc")

/** Every way into the lab from outside, in the order of the schema; a device that is still starting is listed and not ready. */
export function labAccess(topology: NormalizedTopology, status: DeployStatus | null): LabAccess[] {
  return topology.Devices.filter((device) => device.Type === "node").flatMap((device) => {
    const ready = stageFor(device, status).kind === "ready"
    const live = (status?.Access ?? []).filter((entry) => entry.Device === device.Name).map((entry) => entry.Port)
    const declared = device.Access.flatMap((entry) => entry.Kind === "http" && entry.Port ? [Number(entry.Port)] : [])
    const ports = [...new Set(live.length > 0 ? live : declared)]
    const one = (kind: WindowKind, port = 0): LabAccess => ({ id: accessId(kind, device.Name, port), device: device.Name, kind, port, ready: kind === "http" ? ready && live.includes(port) : ready })
    return [...(hasScreen(device) ? [one("vnc")] : []), ...(hasConsole(device) ? [one("terminal")] : []), ...ports.map((port) => one("http", port))]
  })
}
