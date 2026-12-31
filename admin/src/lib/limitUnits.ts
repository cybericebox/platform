import type { LimitKind } from "@/api/platformLimits"

/** Display units of typed limits: durations are stored in seconds, sizes in bytes, factors in tenths. */
export type Unit = "hours" | "days" | "years" | "MiB" | "GiB" | "times"

const HOUR = 3600
const DAY = 24 * HOUR

export const UNIT_FACTOR: Record<Unit, number> = {
  hours: HOUR,
  days: DAY,
  years: 365 * DAY,
  MiB: 1024 * 1024,
  GiB: 1024 * 1024 * 1024,
  times: 10,
}

const UNIT_KIND: Record<Unit, LimitKind> = { hours: "duration", days: "duration", years: "duration", MiB: "size", GiB: "size", times: "factor" }

/** The largest allowed unit that divides the value exactly, else the smallest one; none for counts. */
export function bestUnit(kind: LimitKind, value: number, allowed: Unit[]): Unit | undefined {
  const units = allowed.filter((unit) => UNIT_KIND[unit] === kind).sort((a, b) => UNIT_FACTOR[a] - UNIT_FACTOR[b])
  if (units.length === 0) return undefined
  return [...units].reverse().find((unit) => value % UNIT_FACTOR[unit] === 0) ?? units[0]
}

/** Every unit of a kind: a bound of a range is said in a unit where it is a whole number, offered for the field or not. */
export function unitsOfKind(kind: LimitKind): Unit[] {
  return (Object.keys(UNIT_KIND) as Unit[]).filter((unit) => UNIT_KIND[unit] === kind)
}

export function toBase(amount: number, unit: Unit | undefined): number {
  const base = unit ? amount * UNIT_FACTOR[unit] : amount
  // A decimal amount (1.1 times) is a whole base value up to the noise of binary fractions.
  const whole = Math.round(base)
  return Math.abs(base - whole) < 1e-9 ? whole : base
}

export function fromBase(value: number, unit: Unit | undefined): number {
  return unit ? value / UNIT_FACTOR[unit] : value
}
