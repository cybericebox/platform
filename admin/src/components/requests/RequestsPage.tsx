"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { listResourceRequests, type RequestKind, type ResourceRequest } from "@/api/resourceRequests"
import { Badge } from "@/components/ui/badge"
import { Segmented } from "@/components/ui/segmented"
import { LoadingArea } from "@/components/ui/spinner"
import { formatAmount } from "@/components/resources/resourceView"
import { IndexTable, TimeText } from "@ui/table/IndexTable"
import { useIndexList, type ColumnDef, type ListQuery } from "@ui/table/useIndexList"
import { chosen, type FilterDef } from "@ui/table/filters"
import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"
import { getLocale } from "@/lib/language"
import { verdict, type Need } from "@/lib/pageGates"
import { useRole } from "@/lib/useRole"
import { formatDateTime } from "@/lib/locale"
import { StatusBadge } from "./StatusBadge"

type Kind = RequestKind | "all"
const KINDS: Kind[] = ["all", "reservation_change", "machines"]
const STATUSES = ["pending", "approved", "rejected"] as const
const IDENTITY = "subject"
// Each kind is given to who may decide it; the server leaves the other one out of the list.
const DECIDES: Need[][] = [[{ right: "infra.operate", perm: "infrastructure.write" }], [{ right: "module.elevation.decide", perm: "exercises.elevations.read" }]]

export const requestHref = (item: Pick<ResourceRequest, "ID" | "Kind">) => `/laboratory/requests/detail?id=${encodeURIComponent(item.ID)}&kind=${item.Kind}`

/** The list comes whole: the kind, status, search, sorting and paging are done here. */
function pageOf(all: ResourceRequest[], query: ListQuery, kind: Kind): { Items: ResourceRequest[]; Total: number } {
  const statuses: string[] = chosen(query.bag, "status")
  const needle = query.search.trim().toLowerCase()
  const found = all.filter((item) => (kind === "all" || item.Kind === kind) && (statuses.length === 0 || statuses.includes(item.Status))
    && (!needle || `${item.SubjectName} ${item.RequestedByName}`.toLowerCase().includes(needle)))
  const value = (item: ResourceRequest): string | number => query.sortBy === IDENTITY ? item.SubjectName.toLowerCase()
    : query.sortBy === "author" ? item.RequestedByName.toLowerCase()
    : query.sortBy === "kind" ? item.Kind
    : query.sortBy === "status" ? item.Status
    : Date.parse(item.RequestedAt) || 0
  const factor = query.sortDir === "asc" ? 1 : -1
  found.sort((a, b) => { const x = value(a); const y = value(b); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), getLocale())) * factor })
  const from = (query.page - 1) * query.pageSize
  return { Items: found.slice(from, from + query.pageSize), Total: found.length }
}

const COLUMN_KEYS = [
  { key: IDENTITY, width: 240 }, { key: "kind", width: 150 }, { key: "author", width: 170 }, { key: "asked", width: 170 },
  { key: "requested", width: 150 }, { key: "fits", width: 120 }, { key: "status", width: 120 },
]

function Requests() {
  const t = useT()
  const access = useAccess()
  const { can } = useRole()
  // The switch is for who is given both kinds.
  const both = DECIDES.every((needs) => verdict(needs, access, can) === "open")
  const [kind, setKind] = useState<Kind>("all")
  const kindNow = useRef<Kind>("all")
  const columns = useMemo<ColumnDef<ResourceRequest>[]>(() => [
    { key: IDENTITY, label: t("admin.requests.col.subject"), sort: IDENTITY, width: 240, cell: (item) => <Link href={requestHref(item)} className="ib-table__name block min-w-0 truncate text-primary hover:underline" data-overflow-tip={item.SubjectName}>{item.SubjectName}</Link> },
    { key: "kind", label: t("admin.requests.col.kind"), sort: "kind", width: 150, cell: (item) => t(`admin.requests.kind.${item.Kind}`) },
    { key: "author", label: t("admin.requests.col.author"), sort: "author", width: 170, cell: (item) => item.RequestedByName || "—" },
    { key: "asked", label: t("admin.requests.col.asked"), width: 170, phone: "sub", cell: (item) => item.AskedCPUMillicores === null ? t(item.DatesAsked ? "admin.requests.askedDates" : "admin.requests.askedOther") : formatAmount({ CPUMillicores: item.AskedCPUMillicores, MemoryBytes: item.AskedMemoryBytes ?? 0 }) },
    { key: "requested", label: t("admin.requests.col.requestedAt"), sort: "requested", firstDesc: true, dim: true, width: 150, cell: (item) => <TimeText iso={item.RequestedAt}>{formatDateTime(item.RequestedAt, { dateStyle: "short", timeStyle: "short" })}</TimeText> },
    { key: "fits", label: t("admin.requests.col.fits"), width: 120, phone: "sub", short: (item) => item.Fits === null ? null : t("admin.requests.fitsShort", { value: t(item.Fits ? "admin.requests.fits.yes" : "admin.requests.fits.no") }), cell: (item) => item.Fits === null ? "—" : <Badge size="sm" tone={item.Fits ? "ok" : "danger"}>{t(item.Fits ? "admin.requests.fits.yes" : "admin.requests.fits.no")}</Badge> },
    { key: "status", label: t("admin.requests.col.status"), sort: "status", width: 120, cell: (item) => <StatusBadge status={item.Status} /> },
  ], [t])
  const defs = useMemo<FilterDef[]>(() => [
    { key: "status", label: t("admin.requests.col.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(`admin.elevations.status.${value}`) })) },
  ], [t])
  const list = useIndexList<ResourceRequest>({
    table: "admin.requests", columns: COLUMN_KEYS, identity: IDENTITY, defs, defaultSort: { key: "requested", dir: "desc" },
    fetch: async (query) => pageOf(await listResourceRequests(), query, kindNow.current), rowId: (item) => `${item.Kind}:${item.ID}`,
  })
  // The page opens on what waits for a decision, unless the address names its own filter.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("f.status")) list.setBag({ status: { op: "in", v: ["pending"] } })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [])
  function choose(next: Kind) {
    kindNow.current = next
    setKind(next)
    list.reload()
  }
  return <div className="ib-index">
    <IndexTable<ResourceRequest>
      list={list} columns={columns} identity={IDENTITY} title={t("admin.nav.elevations")} rowId={(item) => `${item.Kind}:${item.ID}`} rowLabel={(item) => item.SubjectName}
      defs={defs} searchLabel={t("admin.requests.search")} emptyLabel={t("admin.elevations.empty.filtered")} emptyInitialLabel={t("admin.elevations.empty.all")}
      errorLabel={t("admin.elevations.error.load")} actionsLabel={t("admin.elevations.col.actions")}
      toolbarEnd={both && <Segmented<Kind> label={t("admin.requests.col.kind")} value={kind} onChange={choose} options={KINDS.map((value) => ({ value, label: t(`admin.requests.kind.${value}`) }))} />}
    />
  </div>
}

export function RequestsPage() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Requests /></Suspense>
}
