// The catalog table's filters (components/table) as the request of GET /api/exercises.
import type { ExercisesPageFilter, InfrastructureFilter, ScopeFilter, SuitabilityFilter } from "@/api/exercises/catalog"
import { chosen } from "@ui/table/filters"
import type { ListQuery } from "@ui/table/useIndexList"
import { DIFFICULTY_LEVELS, MAX_AUTHORS, MAX_EVENTS, statusQuery, type StatusFilter } from "@/lib/catalogList"

/** wide: the person sees every storage; the others only the modules of their events. */
export function catalogQuery(query: ListQuery, wide: boolean): ExercisesPageFilter {
  const { bag } = query
  const events = chosen(bag, "event").slice(0, MAX_EVENTS)
  // Events own modules, so a chosen event asks for the modules of events.
  const scope: ScopeFilter = !wide || events.length > 0 ? "event" : ""
  const levels = chosen(bag, "difficulty").map((name) => DIFFICULTY_LEVELS.findIndex((level) => level === name) + 1).filter((level) => level > 0)
  const tags = chosen(bag, "tag")
  const suitability = chosen(bag, "suitability") as Exclude<SuitabilityFilter, "">[]
  const infrastructure = chosen(bag, "infrastructure")[0]
  return {
    search: query.search,
    ...(tags.length ? bag.tag.op === "all" ? { withTags: tags } : { tags } : {}),
    withoutTags: chosen(bag, "withoutTag"),
    statuses: statusQuery(chosen(bag, "status") as StatusFilter[]),
    authors: chosen(bag, "author").slice(0, MAX_AUTHORS),
    difficulties: levels, suitabilities: suitability, scope, events, openTo: chosen(bag, "openTo"),
    infrastructure: (infrastructure === "true" ? "yes" : infrastructure === "false" ? "no" : "") as InfrastructureFilter,
    page: query.page, pageSize: query.pageSize, sortBy: query.sortBy, sortDir: query.sortDir,
  }
}
