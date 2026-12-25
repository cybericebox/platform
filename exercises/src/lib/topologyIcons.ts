import type { DeviceType } from "@/api/exercises/versions"

/** The pictograms a node may wear on the schema, in the groups the picker shows them in. */
export const TOPOLOGY_ICON_GROUPS = [
  { id: "network", keys: ["router", "switch", "switch-l3", "hub", "wifi", "proxy", "internet"] },
  { id: "servers", keys: ["host", "vm", "web", "mail", "dns", "database", "files", "dc"] },
  { id: "workstations", keys: ["workstation", "laptop", "phone", "printer"] },
  { id: "security", keys: ["firewall", "vpn", "ids", "ips", "siem", "attacker"] },
  { id: "industrial", keys: ["camera", "plc"] },
] as const

export type TopologyIconKey = (typeof TOPOLOGY_ICON_GROUPS)[number]["keys"][number]

export const TOPOLOGY_ICONS = Object.fromEntries(TOPOLOGY_ICON_GROUPS.flatMap((group) => group.keys.map((key) => [key, true]))) as Record<TopologyIconKey, true>

export function defaultTopologyIcon(type: DeviceType, profile?: string): TopologyIconKey {
  return type === "unmanaged-switch" ? "switch" : type === "hub" ? "hub" : profile === "vm" ? "vm" : "host"
}

/** The chosen pictogram of a device; without a choice its kind's own, and for a key this version does not know the server. */
export function topologyIconFor(
  device: { ID: string; Type: DeviceType; Profile?: string },
  visual: Record<string, unknown> | null,
): TopologyIconKey {
  if (device.Type !== "node") return defaultTopologyIcon(device.Type)
  const icons = visual?.icons
  const selected = icons && typeof icons === "object" && !Array.isArray(icons)
    ? (icons as Record<string, unknown>)[device.ID] : undefined
  if (typeof selected !== "string") return defaultTopologyIcon(device.Type, device.Profile)
  return Object.hasOwn(TOPOLOGY_ICONS, selected) ? selected as TopologyIconKey : "host"
}
