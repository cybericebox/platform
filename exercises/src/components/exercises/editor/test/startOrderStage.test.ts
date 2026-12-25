import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }))

import type { DeployDeviceStatus } from "@/api/exercises/deploy"
import type { DeviceStage } from "@/lib/testLab"
import { stageText } from "./DeviceList"

const stage = (kind: DeviceStage["kind"]) => ({ kind, step: 0, steps: 3, attempt: 0, hasInit: false }) as DeviceStage

describe("a device with a start order", () => {
  it("says what it waits for, and which one did not start", () => {
    const waiting: DeployDeviceStatus = { Name: "web", Ready: false, WaitingFor: ["db", "cache"] }
    expect(stageText(stage("waiting"), waiting)).toBe('ed.d.dev.waitingFor{"devices":"db, cache"}')
    const failed: DeployDeviceStatus = { Name: "web", Ready: false, Scheduling: { State: "Failed", QueuedAt: null, DispatchedAt: null, StartedAt: null, Failure: { Reason: "DependencyFailed", Message: "", RestartCount: 0, At: null, Dependency: "db" } } }
    expect(stageText(stage("failed"), failed)).toBe('ed.d.dev.dependencyFailed{"device":"db"}')
  })
})
