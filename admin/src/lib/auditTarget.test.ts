import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/origins", () => ({ exercisesOrigin: "https://exercises.example.test" }))
import { auditTargetLink } from "./auditTarget"

const target = (Kind: string, over: object = {}) => ({ Kind, ID: "a1", Name: "Name", Exists: true, ...over })

describe("auditTargetLink", () => {
  it("leads to the page of the object, or to its list", () => {
    expect(auditTargetLink(target("event"))).toEqual({ href: "/events/detail?id=a1" })
    expect(auditTargetLink(target("role"))).toEqual({ href: "/access/role?key=a1" })
    expect(auditTargetLink(target("agent"))).toEqual({ href: "/laboratory/clusters" })
    expect(auditTargetLink(target("exercise"))).toEqual({ href: "https://exercises.example.test/detail?id=a1", external: true })
  })
  it("gives no link to what is gone or has no page", () => {
    expect(auditTargetLink(target("event", { Exists: false }))).toBeNull()
    expect(auditTargetLink(target("team"))).toBeNull()
  })
})
