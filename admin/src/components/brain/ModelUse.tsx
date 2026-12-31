"use client"

import { useEffect, useState } from "react"
import { getBrainInference, type BrainModelUse, type BrainModelUseRow, type BrainRoleInfo } from "@/api/brain"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { useT } from "@/i18n/useT"
import { formatNumber } from "@/lib/locale"
import { roleName } from "./roles"

const P = "admin.brain.usage.models."

/** What the models were asked in the period, by role and model; the role names are the brain's own. */
export function ModelUse({ use }: { use: BrainModelUse }) {
  const t = useT()
  const [roles, setRoles] = useState<BrainRoleInfo[]>([])
  useEffect(() => { getBrainInference().then((now) => setRoles(now.RoleList ?? [])).catch(() => { /* The keys stand in for the names. */ }) }, [])
  const name = (row: BrainModelUseRow) => (row.Role ? roleName(roles, row.Role) : t("admin.brain.seat.main.name"))
  const columns: Column<BrainModelUseRow>[] = [
    { key: "role", header: t(P + "role"), cell: (row) => <span className="flex min-w-0 flex-col"><span className="font-medium text-foreground">{name(row)}</span><span className="text-xs text-muted-foreground">{row.Model}</span></span> },
    { key: "calls", header: t(P + "calls"), numeric: true, cell: (row) => formatNumber(row.Calls) },
    { key: "failed", header: t(P + "failed"), numeric: true, cell: (row) => formatNumber(row.FailedCalls) },
    { key: "input", header: t(P + "input"), numeric: true, cell: (row) => formatNumber(row.InputTokens) },
    { key: "output", header: t(P + "output"), numeric: true, cell: (row) => formatNumber(row.OutputTokens) },
    // The unit is the model server's own, so no currency is named; a sum over part of the calls says so.
    { key: "cost", header: t(P + "cost"), numeric: true, cell: (row) => row.Cost === null ? "—" : <>{formatNumber(row.Cost, { maximumFractionDigits: 4 })}{row.CostedCalls < row.Calls && <span className="block text-xs text-muted-foreground">{t(P + "partial", { count: formatNumber(row.CostedCalls) })}</span>}</> },
  ]
  return <div className="mt-4">
    <h3 className="mb-2 text-sm font-semibold text-foreground">{t(P + "title")}</h3>
    <DataTable columns={columns} rows={use.Rows ?? []} rowKey={(row) => `${row.Endpoint}|${row.Role}|${row.Model}`} ariaLabel={t(P + "title")} emptyMessage={t(P + "empty")} minHeight={120} />
    {use.Incomplete && <p className="mt-2 text-xs text-muted-foreground">{t(P + "incomplete")}</p>}
  </div>
}
