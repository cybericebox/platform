/**
 * noTestLabRoom.ts — 409 72509 «no free resources for a test lab now».
 * The starts a booking may have come from GET /test-labs/room.
 */
import { exerciseErrorCode } from "@/lib/exerciseErrors"
import type { Amount } from "@/api/exercises/testLabs"
import { deviceAmount } from "@/lib/deviceResources"
import type { ResourcesConfig } from "@/api/exercises/capabilities"
import type { NormalizedVariant, VersionResources } from "@/api/exercises/versions"

export const ERR_NO_TEST_LAB_ROOM = 72509
/** 409 72508 on a test start: what runs on the platform leaves no room that can be told; a booking does not help. */
export const ERR_NOT_ENOUGH_RESERVED = 72508

/** 409 72523: no cluster can ever run a lab of this size, so there is no window to book. */
export const ERR_NEVER_FITS = 72523
/** 409 73103: no connected cluster runs this kind of machine now. */
const ERR_NO_MACHINE_KIND = 73103

/** A start refused for want of a place for the lab: the start dialog says what can be done about it. */
export const isStartWithoutRoom = (error: unknown) => [ERR_NO_TEST_LAB_ROOM, ERR_NEVER_FITS, ERR_NO_MACHINE_KIND].includes(exerciseErrorCode(error) ?? 0)

/** What a test of one variant takes. */
export type TestSize = { size: Amount; largestDevice: Amount }

export function isNoTestLabRoom(error: unknown): boolean {
  return exerciseErrorCode(error) === ERR_NO_TEST_LAB_ROOM
}

/**
 * What a test of the variant needs: the server's total for it (else the largest variant), and the
 * largest single device (from the platform presets), which must fit one node.
 */
export function variantBookingSize(variant: NormalizedVariant, resources: VersionResources | null, config: ResourcesConfig): { size: Amount; largestDevice: Amount } {
  const own = resources?.Variants.find((entry) => entry.VariantID === variant.ID)
  const total = own ?? resources?.Max ?? null
  const devices = variant.Topology.Devices.map((device) => deviceAmount(device, config))
  const sum = devices.reduce<Amount>((acc, d) => ({ CPUMillicores: acc.CPUMillicores + d.CPUMillicores, MemoryBytes: acc.MemoryBytes + d.MemoryBytes }), { CPUMillicores: 0, MemoryBytes: 0 })
  return {
    size: total ? { CPUMillicores: total.CPUMillicores, MemoryBytes: total.MemoryBytes } : sum,
    largestDevice: devices.reduce<Amount>((acc, d) => ({ CPUMillicores: Math.max(acc.CPUMillicores, d.CPUMillicores), MemoryBytes: Math.max(acc.MemoryBytes, d.MemoryBytes) }), { CPUMillicores: 0, MemoryBytes: 0 }),
  }
}
