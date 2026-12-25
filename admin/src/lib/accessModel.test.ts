import { describe, expect, it } from "vitest"
import { sortRoles } from "./accessModel"

const role = (Key: string, Kind: string, Name = Key) => ({ Key, Kind, Name })

describe("the list of roles", () => {
  it("puts the platform first, then events, then modules; ready-made roles before the composed ones", () => {
    const sorted = sortRoles([role("event_jury", "event"), role("catalog_author", "module"), role("r-2", "platform", "Яна"), role("admin", "platform"), role("r-1", "platform", "Анна"), role("super_admin", "platform")])
    expect(sorted.map((r) => r.Key)).toEqual(["super_admin", "admin", "r-1", "r-2", "event_jury", "catalog_author"])
  })
})
