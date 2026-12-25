import { networkRoots, type TopologyFormValues } from "@/lib/editor/schemas/infra"
import { isGatewayType } from "@/lib/gatewayTypes"
import { TOPOLOGY_ICONS } from "@/lib/topologyIcons"
import { GATEWAY_PORT, isForwardingPort } from "@/lib/topologyPorts"

/** What is allowed and yet worth telling the author (the backend warns the same way at import): nothing here stops a
 *  save or a publication. */

/** The platform gives the labs their networks from 10.128.0.0/9. */
export const PLATFORM_RANGE = "10.128.0.0/9"

/** Whether an address typed by hand, with or without its mask, may meet one the platform hands out. */
export function inPlatformRange(address: string): boolean {
  const match = /^10\.(\d{1,3})\.\d{1,3}\.\d{1,3}(\/\d{1,2})?$/.exec(address.trim())
  return match !== null && Number(match[1]) >= 128 && Number(match[1]) <= 255
}

/** An interface that asks for DHCP in a network (it is cabled) where no gateway serves it. */
export function dhcpUnserved(topology: Pick<TopologyFormValues, "Devices" | "Connections">, deviceId: string, interfaceName: string): boolean {
  const cabled = topology.Connections.some((connection) => connection.Endpoints.some((end) => end.DeviceID === deviceId && end.Interface === interfaceName))
  if (!cabled) return false
  const rootOf = networkRoots(topology)
  const network = rootOf({ DeviceID: deviceId, Interface: interfaceName })
  return !topology.Devices.some((device) => isGatewayType(device.Type) && device.DHCP && rootOf({ DeviceID: device.ID, Interface: GATEWAY_PORT }) === network)
}

export type LayoutSection = "icons" | "positions" | "labelOffsets" | "portLabelOffsets"
/** An entry of the picture of the schema that names no device, port or pictogram; `key` is its key in the section. */
export type LayoutProblem = { section: LayoutSection; key: string; device: string; port?: string; icon?: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const entries = (visual: Record<string, unknown> | null | undefined, section: LayoutSection): [string, unknown][] => {
  const value = visual?.[section]
  return value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value).sort(([a], [b]) => a.localeCompare(b)) : []
}

function portKey(key: string): [string, string] | null {
  try {
    const parts: unknown = JSON.parse(key)
    return Array.isArray(parts) && parts.length === 2 ? [String(parts[0]), String(parts[1])] : null
  } catch {
    return null
  }
}

function hasPort(device: TopologyFormValues["Devices"][number], port: string): boolean {
  if (device.Type === "unmanaged-switch" || device.Type === "hub") return isForwardingPort(port)
  if (isGatewayType(device.Type)) return port === GATEWAY_PORT
  return [...device.Interfaces, ...(device.ConsolePorts ?? []), ...(device.SerialPorts ?? [])].some((item) => item.Name === port)
}

/** The entries to show the author until they are corrected or removed. A name is kept as written (the key is the name);
 *  an entry left by a removed device (its key is that device's id) is not one. */
export function layoutProblems(devices: TopologyFormValues["Devices"], visual: Record<string, unknown> | null | undefined): LayoutProblem[] {
  const out: LayoutProblem[] = []
  const byID = new Map(devices.map((device) => [device.ID, device]))
  const unknown = (section: LayoutSection, key: string, id: string) => {
    if (byID.has(id)) return false
    if (!UUID_RE.test(id)) out.push({ section, key, device: id })
    return true
  }
  for (const [key, icon] of entries(visual, "icons")) {
    if (unknown("icons", key, key)) continue
    const device = byID.get(key)!
    if (device.Type !== "node" || !Object.hasOwn(TOPOLOGY_ICONS, String(icon))) out.push({ section: "icons", key, device: device.Name, icon: String(icon) })
  }
  for (const section of ["positions", "labelOffsets"] as const) for (const [key] of entries(visual, section)) unknown(section, key, key)
  for (const [key] of entries(visual, "portLabelOffsets")) {
    const parts = portKey(key)
    if (!parts || unknown("portLabelOffsets", key, parts[0])) continue
    const device = byID.get(parts[0])!
    if (!hasPort(device, parts[1])) out.push({ section: "portLabelOffsets", key, device: device.Name, port: parts[1] })
  }
  return out
}

/** The picture without that entry. */
export function withoutLayoutEntry(visual: Record<string, unknown>, problem: LayoutProblem): Record<string, unknown> {
  return { ...visual, [problem.section]: Object.fromEntries(entries(visual, problem.section).filter(([key]) => key !== problem.key)) }
}
