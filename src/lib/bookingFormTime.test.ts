import { describe, expect, it } from "vitest"
import { toLocalInput } from "./bookingFormTime"

describe("the picker value of an instant", () => {
  it("is empty for an invalid one", () => {
    expect(toLocalInput("invalid")).toBe("")
    expect(toLocalInput("2026-10-20T14:30:00Z")).toMatch(/^2026-10-20T\d\d:30$/)
  })
})
