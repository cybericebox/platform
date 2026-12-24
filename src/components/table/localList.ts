// The search, filters, order and pages of an index table whose rows the server gives all at once, pure.
import { getLocale } from "@/lib/language"
import type { Cond, FilterBag, FilterDef } from "./filters"
import type { ListPage, ListQuery } from "./useIndexList"

export type LocalSpec<Row> = {
  /** The text the search looks in. */
  search: (row: Row) => string
  /** By the sort field of the column. */
  sort: Record<string, (row: Row) => string | number>
  /** By the key of the filter; a filter without an entry is applied by the server. */
  match?: Record<string, (row: Row, cond: Cond) => boolean>
}

export function matchChoice(values: readonly string[], { op, v }: Cond): boolean {
  if (op === "empty") return values.length === 0
  if (op === "not_empty") return values.length > 0
  const any = v.some((value) => values.includes(value))
  return op === "not_in" ? !any : any
}

export function matchNumber(value: number, { op, v }: Cond): boolean {
  const than = Number(v[0])
  if (Number.isNaN(than)) return true
  return op === "gt" ? value > than : op === "gte" ? value >= than : op === "lt" ? value < than : value === than
}

const fits = <Row>(row: Row, bag: FilterBag, spec: LocalSpec<Row>) => Object.entries(bag).every(([key, cond]) => spec.match?.[key]?.(row, cond) ?? true)

export function localPage<Row>(rows: readonly Row[], query: ListQuery, spec: LocalSpec<Row>): ListPage<Row> {
  const locale = getLocale()
  const needle = query.search.trim().toLocaleLowerCase(locale)
  const by = spec.sort[query.sortBy]
  const found = rows.filter((row) => (!needle || spec.search(row).toLocaleLowerCase(locale).includes(needle)) && fits(row, query.bag, spec))
  if (by) {
    const sign = query.sortDir === "asc" ? 1 : -1
    found.sort((a, b) => { const x = by(a), y = by(b); return sign * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), locale)) })
  }
  return { Items: found.slice((query.page - 1) * query.pageSize, query.page * query.pageSize), Total: found.length }
}

/** How many rows each value of a choice filter would leave under the other filters. */
export function localFacets<Row>(rows: readonly Row[], def: FilterDef, others: FilterBag, spec: LocalSpec<Row>): Record<string, number> {
  const rest = rows.filter((row) => fits(row, others, spec))
  return Object.fromEntries((def.options ?? []).map(({ value }) => [value, rest.filter((row) => spec.match?.[def.key]?.(row, { op: "in", v: [value] }) ?? true).length]))
}
