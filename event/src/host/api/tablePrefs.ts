// The view of a table kept on the server per person. Own session only.
//   GET    /api/auth/account/table-prefs/{tableKey}   -> prefs, or null when none is saved
//   PUT    /api/auth/account/table-prefs/{tableKey}   -> the saved prefs (every field optional)
//   DELETE /api/auth/account/table-prefs/{tableKey}   -> "Reset view"
import { manageApiError } from "@/api/manage"
import { requireApiOrigin } from "@/utils/origins"

export type TablePrefs = {
  ColumnOrder?: string[]
  ColumnWidths?: Record<string, number>
  Hidden?: string[]
  Sort?: { Key: string; Dir: "asc" | "desc" } | null
  PageSize?: number
}

async function request<T>(method: "GET" | "PUT" | "DELETE", tableKey: string, body?: TablePrefs): Promise<T> {
  const response = await fetch(`${requireApiOrigin()}/api/auth/account/table-prefs/${encodeURIComponent(tableKey)}`, {
    method, credentials: "include", cache: "no-store",
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw await manageApiError(response)
  const answer = response.status === 204 ? null : ((await response.json().catch(() => null)) as { Data?: unknown } | null)
  return (answer?.Data ?? null) as T
}

export const getTablePrefs = (tableKey: string) => request<TablePrefs | null>("GET", tableKey)
export const putTablePrefs = (tableKey: string, prefs: TablePrefs) => request<TablePrefs>("PUT", tableKey, prefs)
export const deleteTablePrefs = (tableKey: string) => request<null>("DELETE", tableKey)