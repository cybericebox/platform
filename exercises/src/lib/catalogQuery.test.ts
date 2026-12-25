import { describe, expect, it } from "vitest"
import type { ListQuery } from "@/components/table/useIndexList"
import { MAX_AUTHORS, MAX_EVENTS } from "./catalogList"
import { catalogQuery } from "./catalogQuery"

const query = (bag: Record<string, { op: string; v: string[] }> = {}): ListQuery =>
  ({ search: "sql", bag, page: 2, pageSize: 25, sortBy: "name", sortDir: "asc" }) as unknown as ListQuery

describe("catalogQuery", () => {
  it("sends the chosen filters in one paged request", () => {
    expect(catalogQuery(query({
      status: { op: "in", v: ["draft"] }, tag: { op: "all", v: ["web"] }, withoutTag: { op: "in", v: ["old"] },
      difficulty: { op: "in", v: ["easy", "hard"] }, infrastructure: { op: "is", v: ["false"] },
    }), true)).toMatchObject({
      search: "sql", statuses: ["draft_only"], withTags: ["web"], withoutTags: ["old"], difficulties: [2, 4], infrastructure: "no",
      scope: "", page: 2, pageSize: 25, sortBy: "name", sortDir: "asc",
    })
  })

  it("asks for any of the tags in the «any» mode", () => {
    const filter = catalogQuery(query({ tag: { op: "in", v: ["web", "pcap"] } }), true)
    expect(filter.tags).toEqual(["web", "pcap"])
    expect(filter).not.toHaveProperty("withTags")
  })

  it("asks only for event modules without the wide access or with a chosen event, within the server limits", () => {
    const many = Array.from({ length: MAX_EVENTS + 5 }, (_, i) => `id${i}`)
    expect(catalogQuery(query(), false).scope).toBe("event")
    const filter = catalogQuery(query({ event: { op: "in", v: many }, author: { op: "in", v: many } }), true)
    expect(filter.scope).toBe("event")
    expect(filter.events).toHaveLength(MAX_EVENTS)
    expect(filter.authors).toHaveLength(MAX_AUTHORS)
  })
})
