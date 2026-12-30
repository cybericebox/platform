"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import { CsvExportButton, type Column } from "@/components/analytics"
import { PagedTable } from "@/components/analytics/PagedTable"
import { PersonRow } from "@/components/users/PersonRow"
import { useAccess } from "@/lib/access"
import { roleName, sortRoles } from "@/lib/accessModel"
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
  const { roles } = useAccess()
  const columns: Column<UsersPerson>[] = [
    { key: "name", header: t("admin.platformAnalytics.users.people.name"), cell: (row) => <PersonRow link size="sm" email={false} person={{ ID: row.ID, FirstName: row.Name, Email: row.Email }} />, sortValue: (row) => row.Name },
    { key: "email", header: t("admin.users.col.email"), cell: (row) => row.Email },
    { key: "role", header: t("admin.platformAnalytics.users.people.role"), cell: (row) => <Link href={`/users?f.role=in%3A${encodeURIComponent(row.Role)}`} className="hover:underline">{roleLabel(row.Role)}</Link>, sortValue: (row) => row.Role },
    { key: "eventsJoined", header: t("admin.platformAnalytics.users.people.events"), cell: (row) => formatCount(row.EventsJoined), sortValue: (row) => row.EventsJoined, numeric: true },
    { key: "solves", header: t("admin.platformAnalytics.users.people.solves"), cell: (row) => formatCount(row.Solves), sortValue: (row) => row.Solves, numeric: true },
  ]
  return <PagedTable<UsersPerson> section="users" path="people" period={false} columns={columns} rowKey={(row) => row.ID}
    title={t("admin.platformAnalytics.users.people.title")} hint={`${t("admin.platformAnalytics.users.people.subtitleAll")} ${t("admin.platformAnalytics.users.people.hint")}`}
    filters={roles.length ? [{ key: "role", label: t("admin.platformAnalytics.users.people.role"), type: "choice", ops: ["in"], options: [...sortRoles(roles.filter((role) => role.Kind === "platform")).map((role) => ({ value: role.Key, label: roleName(role.Key, role.Name) })), { value: "user", label: roleLabel("user") }] }] : []}
    actions={({ loading, error, empty, params }) => <CsvExportButton section="users" table="people" params={params} disabled={loading || !!error || empty} />}
    ariaLabel={t("admin.platformAnalytics.users.people.title")} emptyMessage={t("admin.platformAnalytics.users.people.empty")} notFoundMessage={t("ui.table.nothingFound")} errorMessage={t("admin.platformAnalytics.users.people.error")}
    searchLabel={t("admin.platformAnalytics.users.people.search")} defaultSort={{ field: "eventsJoined", direction: "desc" }} />
}
