"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import type { ColumnDef } from "@ui/table/useIndexList"

// The templates of messages look the same in the platform panel and in an event: these are their columns. A site adds
// what only it has at the end (who saved it; whether the event sends it).
export type TemplateRow = {
  name: string
  /** Null: there is nothing to open. */
  href: string | null
  /** A "?" beside the name. */
  hint?: ReactNode
  kind: "triggered" | "custom"
  updatedAt: string | null
}

export function templateColumns<Row extends TemplateRow>({ labels, kindLabel, status, date }: {
  labels: { template: string; kind: string; status: string; updated: string }
  kindLabel: (kind: Row["kind"]) => string
  status: (row: Row) => ReactNode
  date: (value: string) => string
}): ColumnDef<Row>[] {
  return [
    { key: "name", label: labels.template, sort: "name", width: 360, cell: (row) => <span className="flex min-w-0 items-center gap-1">
      {row.href ? <Link href={row.href} data-overflow-tip={row.name} className="block truncate font-medium hover:underline">{row.name}</Link> : <span className="truncate">{row.name}</span>}
      {row.hint}
    </span> },
    { key: "kind", label: labels.kind, sort: "kind", width: 150, cell: (row) => <span className={row.kind === "custom" ? "ib-tag ib-tag--ok" : "ib-tag"}>{kindLabel(row.kind)}</span> },
    { key: "status", label: labels.status, sort: "status", width: 240, phone: "line", cell: status },
    { key: "updated", label: labels.updated, sort: "updated", firstDesc: true, dim: true, width: 180, cell: (row) => (row.updatedAt ? date(row.updatedAt) : "—") },
  ]
}
