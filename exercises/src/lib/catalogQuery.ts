// The catalog table's filters (components/table) as the request of GET /api/exercises.
import type { ExercisesPageFilter, InfrastructureFilter, ScopeFilter, SuitabilityFilter } from "@/api/exercises/catalog"
import { chosen } from "@/components/table/filters"
import type { ListQuery } from "@/components/table/useIndexList"
import { DIFFICULTY_LEVELS, MAX_AUTHORS, MAX_EVENTS, statusQuery, type StatusFilter } from "@/lib/catalogList"

/** wide: the person sees every storage; the others only the modules of their events. */
export function catalogQuery(query: ListQuery, wide: boolean): ExercisesPageFilter {
  const { bag } = query
  const events = chosen(bag, "event").slice(0, MAX_EVENTS)
  const scopes = chosen(bag, "scope")
  // Events own modules, so a chosen event asks for the storage of events; both storages are the same as none.
  const scope: ScopeFilter = !wide || events.length > 0 ? "event" : scopes.length === 1 ? scopes[0] as ScopeFilter : ""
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
    difficulties: levels, suitabilities: suitability, scope, events,
    infrastructure: (infrastructure === "true" ? "yes" : infrastructure === "false" ? "no" : "") as InfrastructureFilter,
    page: query.page, pageSize: query.pageSize, sortBy: query.sortBy, sortDir: query.sortDir,
  }
}
