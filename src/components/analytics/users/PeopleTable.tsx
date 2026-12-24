"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import { CsvExportButton, type Column } from "@/components/analytics"
import { PagedTable } from "@/components/analytics/PagedTable"
import { PersonRow } from "@/components/users/PersonRow"
import { roleLabel } from "@/lib/roles"
import type { UsersPerson } from "@/api/platformAnalyticsOverview"
import { formatCount } from "../overview/format"

/**
 * The accounts ranked by the events they joined, paged, searched and sorted on the server (the whole list, not a top
 * 100). Per-user data, so it is rendered (and fetched) only for a caller holding analytics.users.read; it ignores the
 * chosen period.
 */
export function PeopleTable() {
  const t = useT()
  const columns: Column<UsersPerson>[] = [
    { key: "name", header: t("admin.platformAnalytics.users.people.name"), cell: (row) => <PersonRow link size="sm" person={{ ID: row.ID, FirstName: row.Name, Email: row.Email }} />, sortValue: (row) => row.Name },
    { key: "role", header: t("admin.platformAnalytics.users.people.role"), cell: (row) => <Link href={`/users?f.role=in%3A${encodeURIComponent(row.Role)}`} className="hover:underline">{roleLabel(row.Role)}</Link>, sortValue: (row) => row.Role },
    { key: "eventsJoined", header: t("admin.platformAnalytics.users.people.events"), cell: (row) => formatCount(row.EventsJoined), sortValue: (row) => row.EventsJoined, numeric: true },
    { key: "solves", header: t("admin.platformAnalytics.users.people.solves"), cell: (row) => formatCount(row.Solves), sortValue: (row) => row.Solves, numeric: true },
  ]
  return <PagedTable<UsersPerson> section="users" path="people" period={false} columns={columns} rowKey={(row) => row.ID}
    title={t("admin.platformAnalytics.users.people.title")} hint={`${t("admin.platformAnalytics.users.people.subtitleAll")} ${t("admin.platformAnalytics.users.people.hint")}`}
    actions={({ loading, error, empty }) => <CsvExportButton section="users" table="people" disabled={loading || !!error || empty} />}
    ariaLabel={t("admin.platformAnalytics.users.people.title")} emptyMessage={t("admin.platformAnalytics.users.people.empty")} notFoundMessage={t("admin.table.nothingFound")} errorMessage={t("admin.platformAnalytics.users.people.error")}
    searchLabel={t("admin.platformAnalytics.users.people.search")} defaultSort={{ field: "eventsJoined", direction: "desc" }} />
}
