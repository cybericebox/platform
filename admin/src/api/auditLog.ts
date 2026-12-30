/**
 * auditLog.ts — the admin audit log (audit.view).
 *
 * GET /api/admin/audit-log, all parameters optional. Repeated, any of the values: actorID, permission, route, method,
 * status (a code or a class like 4xx), targetKind. One value: targetName (contains), from / to (RFC3339, inclusive;
 * to before from is a 400), cursor (opaque), limit (1-200, default 50).
 * Newest first; NextCursor is "" on the last page.
 */
import { apiGet } from "@/api/client"

export const AUDIT_PAGE_SIZE = 50

/** An object of an entry. The name stays after the object is deleted; Exists: it can still be opened. */
export type AuditTarget = { Kind: string; ID: string; Name: string; Exists: boolean }

export type AuditRecord = {
  ID: string
  ActorID: string
  Permission: string
  Method: string
  Route: string
  ResponseStatus: number
  CreatedAt: string
  Targets?: AuditTarget[] | null
  Changes?: AuditChange[] | null
}

/** One changed field. A secret, or a field the route does not list, has Redacted and no values. */
export type AuditChange = { Field: string; Before?: string | null; After?: string | null; Redacted?: boolean }

export type AuditPage = { Items: AuditRecord[]; NextCursor: string; /** Of the whole filter; on the first page only. */ Total: number | null }

/** Parameter name to its values; an empty list is not sent. */
export type AuditFilters = Partial<Record<"actorID" | "permission" | "route" | "method" | "status" | "targetKind" | "targetName" | "from" | "to", string[]>>

/** What the filters are chosen from. */
export type AuditFacets = { Permissions: string[]; Routes: { Method: string; Route: string }[]; TargetKinds: string[] }

export function auditQuery(filters: AuditFilters, cursor = "", limit?: number): string {
  const params = new URLSearchParams()
  for (const [name, values] of Object.entries(filters)) for (const value of values ?? []) if (value) params.append(name, value)
  if (cursor) params.set("cursor", cursor)
  if (limit) params.set("limit", String(limit))
  const query = params.toString()
  return `/api/admin/audit-log${query ? `?${query}` : ""}`
}

export function listAuditLog(filters: AuditFilters, cursor = "", limit = AUDIT_PAGE_SIZE): Promise<AuditPage> {
  return apiGet<AuditPage>(auditQuery(filters, cursor, limit === AUDIT_PAGE_SIZE ? undefined : limit)).then((page) => ({ Items: page?.Items ?? [], NextCursor: page?.NextCursor ?? "", Total: page?.Total ?? null }))
}

export const getAuditFacets = () => apiGet<Partial<AuditFacets> | null>("/api/admin/audit-log/facets")
  .then((facets): AuditFacets => ({ Permissions: facets?.Permissions ?? [], Routes: facets?.Routes ?? [], TargetKinds: facets?.TargetKinds ?? [] }))

/** GET /api/admin/audit-log/export: the CSV of the same filter (the Changes column as text). */
export function auditExportPath(filters: AuditFilters): string {
  return auditQuery(filters).replace("/api/admin/audit-log", "/api/admin/audit-log/export")
}
