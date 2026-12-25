/** "Start this device after others": only nodes, at most MAX_START_AFTER, never itself and never in a circle (the backend
 *  holds the same rules at publication). */
export const MAX_START_AFTER = 8

type Node = { ID: string; Type: string; StartAfter?: string[] }

/** Whether `from` already waits for `target`, directly or through others. */
function waitsFor(devices: Node[], from: string, target: string): boolean {
  const seen = new Set<string>()
  const queue = [from]
  while (queue.length) {
    for (const next of devices.find((device) => device.ID === queue[0])?.StartAfter ?? []) {
      if (next === target) return true
      if (!seen.has(next)) { seen.add(next); queue.push(next) }
    }
    queue.shift()
  }
  return false
}

/** The nodes a device may be set to start after; `blocked` says why one cannot be added now (a chosen one stays free). */
export function startOrderChoices<T extends Node>(devices: T[], deviceId: string): { device: T; blocked: "circle" | "limit" | null }[] {
  const chosen = devices.find((device) => device.ID === deviceId)?.StartAfter ?? []
  return devices.filter((device) => device.Type === "node" && device.ID !== deviceId).map((device) => ({
    device,
    blocked: chosen.includes(device.ID) ? null : waitsFor(devices, device.ID, deviceId) ? "circle" : chosen.length >= MAX_START_AFTER ? "limit" : null,
  }))
}

/** The devices with nobody waiting for the removed one. */
export function withoutStartAfter<T extends Node>(devices: T[], removed: string): T[] {
  return devices.map((device) => device.StartAfter?.includes(removed) ? { ...device, StartAfter: device.StartAfter.filter((id) => id !== removed) } : device)
}
