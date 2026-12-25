import { describe, expect, it } from "vitest"
import { losesAccess, normalizeAccess } from "./access"

const event = (ID: string, extra: object = {}) => ({ ID, Name: ID, Tag: ID, CanWrite: true, InfrastructureAllowed: true, ...extra })
const access = (events: object[], extra: object = {}) => normalizeAccess({ CanImport: true, ...extra, Events: events })

describe("losesAccess", () => {
  const before = access([event("a"), event("b")])

  it("is quiet when nothing is taken away", () => {
    expect(losesAccess(before, access([event("b"), event("a", { Name: "renamed" }), event("c")]))).toBe(false)
    expect(losesAccess(before, access([event("a"), event("b")], { CanPublish: true }))).toBe(false)
  })

  it("sees a lost event, a lost right in it and a lost right of the catalog", () => {
    expect(losesAccess(before, access([event("a")]))).toBe(true)
    expect(losesAccess(before, access([event("a"), event("b", { CanWrite: false })]))).toBe(true)
    expect(losesAccess(before, access([event("a"), event("b", { InfrastructureAllowed: false })]))).toBe(true)
    expect(losesAccess(before, access([event("a"), event("b")], { CanImport: false }))).toBe(true)
  })
})
