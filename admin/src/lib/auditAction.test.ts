import { describe, expect, it } from "vitest"
import { auditSubject, auditVerb } from "./auditAction"

describe("the test stands of the catalogue in the audit", () => {
  const start = "/api/exercises/:id/versions/:versionID/variants/:variantID/deploy"
  const run = "/api/exercises/deploys/:deployID"

  it("are started and stopped, not created and deleted, and are no one's account", () => {
    expect([auditVerb("POST", start), auditSubject("self", start)]).toEqual(["start", "testLab"])
    expect([auditVerb("DELETE", run), auditSubject("self", run)]).toEqual(["stop", "testLab"])
    expect(auditVerb("POST", `${run}/devices/:device/reset`)).toBe("reset")
    expect(auditSubject("self", "/api/exercises/test-labs/bookings")).toBe("testLab")
  })
})
