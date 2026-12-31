import { afterEach, describe, expect, it, vi } from "vitest"
import { getStats } from "@/api/resourceCalendar"
import type { Reservation, Timeline } from "@/api/resourceCalendar"
import { resourceObservation } from "@/test/labLifecycle"
import { roundStep, timelineOption } from "@/components/resources/timelineOption"
import { testChartTheme } from "@/test/chartTheme"
import { MIB, amountToText, attentionIDs, buildMaintenanceTracks, buildTimelineModel, rangeFrom, textToAmount } from "./resourceCalendar"

const amount = (cpu: number, mem = 0) => ({ CPUMillicores: cpu, MemoryBytes: mem * MIB })
const at = (hour: number) => `2026-10-05T${String(hour).padStart(2, "0")}:00:00Z`

afterEach(() => vi.restoreAllMocks())

describe("stats observation compatibility", () => {
  const legacy = { At: at(12), Agents: null, Events: null, TestPool: amount(250, 512), TestLabsHeld: amount(500, 200), PendingChangeRequests: 2, OpenAlarms: 3 }
  const response = (data: unknown) => new Response(JSON.stringify({ Data: data }), { headers: { "Content-Type": "application/json" } })

  it.each([undefined, null])("keeps legacy amounts and absent observation %j as unknown", async (Observation) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response({ ...legacy, Observation }))
    expect(await getStats()).toEqual({ ...legacy, Observation: null })
  })

  it("keeps incomplete producer held, pending, group and storage amounts exact without a frontend sum", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response({ ...legacy, Observation: resourceObservation }))
    const result = await getStats()
    expect(result.Observation).toEqual({ ObservedAt: "2026-10-08T12:00:00Z", Complete: false,
      Held: { CPUMillicores: "325", MemoryBytes: "138412032", SnapshotQuotaBytes: "9007199254740993" },
      PendingStarts: { CPUMillicores: "25", MemoryBytes: "16777216" }, GroupServices: { CPUMillicores: "50", MemoryBytes: "16777216" },
      PhysicalStorageBytesAvailable: false, PhysicalStorageBytes: "0" })
    expect(result.TestLabsHeld).toEqual(amount(500, 200))
  })

  it("rejects a malformed present observation rather than replacing it with zero usage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response({ ...legacy, Observation: { ...resourceObservation, Held: { ...resourceObservation.Held, CPUMillicores: 325 } } }))
    await expect(getStats()).rejects.toThrow()
  })
})

const reservation = (over: Partial<Reservation>): Reservation => ({
  ID: "r1", Kind: "event", EventID: "e1", EventName: "CTF", EventTag: "ctf", OwnerID: "", From: at(8), To: at(12), Teams: 2,
  PerTeam: amount(500), LargestDevice: amount(100), BufferPercent: 15, Dynamic: amount(0), TailGapMinutes: 60, StartLeadMinutes: 60, Size: amount(1000, 2048),
  Placement: null, Unplaced: 0, Covered: true, Used: amount(0), Alarms: null, ...over,
})

const timeline = (over: Partial<Timeline> = {}): Timeline => ({
  From: at(0), To: "2026-10-06T00:00:00Z", SlotMinutes: 15, Reservations: [], Reserved: [], Conflicts: [], Maintenance: [], MaintenanceReported: false,
  Capacity: { Total: amount(4000, 8192), CPUUnlimited: false, MemoryUnlimited: false, TestPool: amount(250, 512), Agents: [] },
  ...over,
})

describe("buildTimelineModel", () => {
  it("puts a reservation above the test pool band with its exact height", () => {
    const model = buildTimelineModel(timeline({ Reservations: [reservation({})] }), "cpu")
    expect(model.pool).toBe(250)
    expect(model.bars).toHaveLength(1)
    expect(model.bars[0]).toMatchObject({ y0: 250, y1: 1250, size: 1000, from: Date.parse(at(8)), to: Date.parse(at(12)) })
    expect(model.capacity).toBe(4000)
  })

  it("stacks reservations that overlap in time and reuses the level when they do not", () => {
    const model = buildTimelineModel(timeline({
      Reservations: [
        reservation({ ID: "a", From: at(8), To: at(12), Size: amount(1000) }),
        reservation({ ID: "b", From: at(10), To: at(14), Size: amount(500) }),
        reservation({ ID: "c", From: at(15), To: at(16), Size: amount(700) }),
      ],
    }), "cpu")
    const byID = Object.fromEntries(model.bars.map((bar) => [bar.id, bar]))
    expect(byID.a.y0).toBe(250)
    expect(byID.b.y0).toBe(1250)
    expect(byID.c.y0).toBe(250)
    expect(model.top).toBe(4000)
  })

  it("never lets overlapping rectangles share height", () => {
    const model = buildTimelineModel(timeline({
      Reservations: [
        reservation({ ID: "a", From: at(8), To: at(10), Size: amount(300) }),
        reservation({ ID: "b", From: at(9), To: at(13), Size: amount(300) }),
        reservation({ ID: "c", From: at(11), To: at(14), Size: amount(300) }),
      ],
    }), "cpu")
    for (const x of model.bars) for (const y of model.bars) {
      if (x.id === y.id || x.from >= y.to || y.from >= x.to) continue
      expect(x.y1 <= y.y0 || y.y1 <= x.y0).toBe(true)
    }
  })

  it("reads memory in bytes and skips reservations without size in that resource", () => {
    const model = buildTimelineModel(timeline({ Reservations: [reservation({}), reservation({ ID: "z", Size: amount(500, 0) })] }), "memory")
    expect(model.bars.map((bar) => bar.id)).toEqual(["r1"])
    expect(model.pool).toBe(512 * MIB)
    expect(model.bars[0].y1).toBe(512 * MIB + 2048 * MIB)
  })

  it("flags an unlimited resource and keeps the capacity unknown when no agent reports it", () => {
    const base = timeline()
    const model = buildTimelineModel({ ...base, Capacity: { ...base.Capacity, Total: amount(0, 0), CPUUnlimited: true } }, "cpu")
    expect(model.unlimited).toBe(true)
    expect(model.capacity).toBeNull()
  })

  it("keeps Covered=false and the conflict ranges", () => {
    const model = buildTimelineModel(timeline({
      Reservations: [reservation({ Covered: false })],
      Conflicts: [{ From: at(9), To: at(10), ReservationIDs: ["r1"], PoolShort: true, Unplaced: 0, Short: amount(100) }],
    }), "cpu")
    expect(model.bars[0].covered).toBe(false)
    expect(model.conflicts).toEqual([{ from: Date.parse(at(9)), to: Date.parse(at(10)), poolShort: true }])
  })
})

describe("attentionIDs", () => {
  it("lists uncovered reservations and the ones named in a conflict", () => {
    const ids = attentionIDs(timeline({
      Reservations: [reservation({ ID: "a", Covered: false }), reservation({ ID: "b" }), reservation({ ID: "c" })],
      Conflicts: [{ From: at(9), To: at(10), ReservationIDs: ["b"], PoolShort: false, Unplaced: 1, Short: amount(100) }],
    }))
    expect([...ids].sort()).toEqual(["a", "b"])
  })
})

describe("timelineOption", () => {
  it("draws the capacity line, the pool band, the conflicts and one rectangle per reservation", () => {
    const model = buildTimelineModel(timeline({
      Reservations: [reservation({}), reservation({ ID: "x", Covered: false, From: at(14), To: at(16) })],
      Conflicts: [{ From: at(9), To: at(10), ReservationIDs: null, PoolShort: false, Unplaced: 0, Short: amount(1) }],
    }), "cpu")
    const option = timelineOption(model, "cpu", testChartTheme, { capacity: "Cap", pool: "Pool", conflict: "Conf", format: String, tooltip: (bar) => bar.label }) as { series: { name: string; data: unknown[]; markLine?: { data: { yAxis: number }[] } }[] }
    const byName = Object.fromEntries(option.series.map((series) => [series.name, series]))
    expect(byName.Pool.data).toHaveLength(1)
    expect(byName.Conf.data).toHaveLength(1)
    expect(byName.reservations.data).toHaveLength(2)
    expect(byName.Cap.markLine?.data).toEqual([{ name: "Cap", yAxis: 4000 }])
  })
})

describe("rangeFrom", () => {
  it("never asks for more than 31 days", () => {
    const { from, to } = rangeFrom(new Date(2026, 9, 5, 15, 30), 90)
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeGreaterThan(30.9)
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeLessThan(31.1)
  })
})

describe("amount text", () => {
  it("round-trips CPU millicores and memory MiB, and treats empty as not set", () => {
    expect(textToAmount({ cpu: "", memoryMiB: "" })).toBeNull()
    expect(textToAmount({ cpu: "500", memoryMiB: "256" })).toEqual({ CPUMillicores: 500, MemoryBytes: 256 * MIB })
    expect(amountToText({ CPUMillicores: 500, MemoryBytes: 256 * MIB })).toEqual({ cpu: "500", memoryMiB: "256" })
  })
})

describe("buildMaintenanceTracks", () => {
  const window = (over: object) => ({ AgentID: "a1", AgentName: "Agent 1", Name: "kernel", Reason: "upgrade", From: at(2), To: at(4) as string | null, Left: amount(0), ...over })

  it("places a window on its agent's track as a share of the range", () => {
    const tracks = buildMaintenanceTracks(timeline({ From: at(0), To: at(10), Maintenance: [window({})] }))
    expect(tracks).toHaveLength(1)
    expect(tracks[0].bands[0]).toMatchObject({ left: 20, width: 20, open: false })
  })

  it("runs a window without an end to the right edge and clips one that starts before the range", () => {
    const tracks = buildMaintenanceTracks(timeline({ From: at(2), To: at(10), Maintenance: [window({ From: at(0), To: null })] }))
    expect(tracks[0].bands[0]).toMatchObject({ left: 0, width: 100, open: true })
  })

  it("groups the windows of one agent and skips the ones outside the range", () => {
    const tracks = buildMaintenanceTracks(timeline({ From: at(0), To: at(10), Maintenance: [window({}), window({ From: at(6), To: at(8) }), window({ AgentID: "a2", AgentName: "Agent 2", From: at(11), To: at(12) })] }))
    expect(tracks).toHaveLength(1)
    expect(tracks[0].bands).toHaveLength(2)
  })

  it("has no tracks when no window is reported", () => {
    expect(buildMaintenanceTracks(timeline({ Maintenance: null }))).toEqual([])
  })
})

describe("buildTimelineModel with an empty answer", () => {
  it("reads missing capacity as no pool and no limit", () => {
    const model = buildTimelineModel({} as Timeline, "cpu")
    expect(model.capacity).toBeNull()
  })
})

describe("the memory axis of the schedule", () => {
  it("steps by round numbers", () => {
    expect([0.3, 1, 1.5, 4, 75, 100].map(roundStep)).toEqual([0.5, 1, 2, 5, 100, 100])
  })
})
