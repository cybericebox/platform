/**
 * errorJournal.ts — the platform error journal (platform.errors.read / platform.errors.write).
 * Daemon handler: handler/errorJournal. JSON PascalCase inside the usual {Status, Data} envelope.
 */
import { apiGet, apiPatch, apiPost, apiPut } from "@/api/client"
import { apiOrigin } from "@/lib/origins"

export const ERROR_KINDS = ["http_5xx", "panic", "http_403", "http_429", "job", "queue", "mail", "lab_agent_offline", "lab_deploy", "lab_cert_expiry", "lab_component", "lab_readiness", "security", "image_registry"] as const
export type ErrorKind = (typeof ERROR_KINDS)[number]
export const ERROR_STATUSES = ["open", "resolved", "ignored"] as const
export type ErrorStatus = (typeof ERROR_STATUSES)[number]

export const MAX_NOTIFY_EMAILS = 20
export const MAX_NOTIFY_CHATS = 20

export type ErrorGroup = {
  ID: string
  Kind: ErrorKind
  Source: string
  Title: string
  Status: ErrorStatus
  Occurrences: number
  FirstSeenAt: string
  LastSeenAt: string
  ResolvedAt: string | null
  LastNotifiedAt: string | null
}

export type ErrorSample = {
  ID: string
  OccurredAt: string
  Message: string
  Stack: string
  Method: string
  Route: string
  HTTPStatus: number | null
  RequestID: string
  UserID: string | null
  Role: string
  Permission: string
  Limiter: string
  Details: Record<string, string> | null
  /** The mail dispatch this failure belongs to (mail failures only). */
  DispatchID?: string | null
}

export type ErrorGroupList = { Items: ErrorGroup[]; Total: number; Limit: number; Offset: number }
export type ErrorDelivery = { ID: string; Channel: string; Target: string; Label: string; Attempts: number; LastError: string; CreatedAt: string; LastAttemptAt: string | null; NextAttemptAt: string | null; DeliveredAt: string | null; CancelledAt?: string | null }
export type ErrorGroupDetail = { Group: ErrorGroup; Samples: ErrorSample[]; Deliveries?: ErrorDelivery[] }

export type ErrorFilters = {
  kinds: ErrorKind[]
  statuses: ErrorStatus[]
  q: string
  /** Request-id prefix (8+ hex), from the reference number of a 500 page: groups with a sample of that request. */
  request?: string
  /** RFC 3339, on last seen. */
  from?: string
  to?: string
}

/**
 * The request id out of what a user quotes: «50310-a1b2c3d4» or «a1b2c3d4» (the part after the last dash), lower case.
 * Undefined when it is not 8 or more hex digits.
 */
export function parseReference(input: string): string | undefined {
  const rid = input.trim().split("-").pop()?.toLowerCase() ?? ""
  return /^[0-9a-f]{8,}$/.test(rid) ? rid : undefined
}

export function groupListPath(filters: ErrorFilters, limit: number, offset: number): string {
  const params = new URLSearchParams()
  if (filters.kinds.length) params.set("kind", filters.kinds.join(","))
  for (const status of filters.statuses) params.append("status", status)
  if (filters.q) params.set("q", filters.q)
  if (filters.request) params.set("request", filters.request)
  if (filters.from) params.set("from", filters.from)
  if (filters.to) params.set("to", filters.to)
  params.set("limit", String(limit))
  params.set("offset", String(offset))
  return `/api/admin/errors?${params.toString()}`
}

export function listErrorGroups(filters: ErrorFilters, limit: number, offset: number, signal?: AbortSignal): Promise<ErrorGroupList> {
  return apiGet<ErrorGroupList>(groupListPath(filters, limit, offset), { signal }).then((list) => ({ ...list, Items: list.Items ?? [] }))
}

export function getErrorGroup(id: string): Promise<ErrorGroupDetail> {
  return apiGet<ErrorGroupDetail>(`/api/admin/errors/${encodeURIComponent(id)}`).then((detail) => ({ ...detail, Samples: detail.Samples ?? [] }))
}

export function setErrorGroupStatus(id: string, status: ErrorStatus): Promise<ErrorGroup> {
  return apiPatch<ErrorGroup>(`/api/admin/errors/${encodeURIComponent(id)}/status`, { Status: status })
}

export type NotFoundStats = {
  From: string
  To: string
  /** One row per day and route; an empty Route counts every unmatched path (bots) together. */
  Days: { Day: string; Route: string; Hits: number }[]
  Routes: { Route: string; Hits: number }[]
  Total: number
}

export function getNotFoundStats(range: { from?: string; to?: string }): Promise<NotFoundStats> {
  const params = new URLSearchParams()
  if (range.from) params.set("from", range.from)
  if (range.to) params.set("to", range.to)
  const query = params.toString()
  return apiGet<NotFoundStats>(`/api/admin/errors/not-found${query ? `?${query}` : ""}`)
    .then((stats) => ({ ...stats, Days: stats.Days ?? [], Routes: stats.Routes ?? [] }))
}

export type TelegramChat = { ChatID: string; Label: string; Failing: boolean; FailingSince: string | null; LastError: string }
export type ErrorEmailRecipient = { Email: string; UserID?: string; FirstName?: string; LastName?: string; Role?: string; Status?: string; EmailConfirmed?: boolean; Eligible: boolean; SeesErrors?: boolean }
export type ErrorSettings = { EmailRecipients?: ErrorEmailRecipient[]; Emails: string[]; EmailToSuperAdmins: boolean; TelegramEnabled: boolean; TelegramChats: TelegramChat[]; UpdatedAt: string }
export type ErrorSettingsInput = { Emails: string[]; EmailToSuperAdmins: boolean; TelegramChats: { ChatID: string; Label: string }[] }
export type TestResult = { Channel: "telegram" | "email" | string; Target: string; Label: string; OK: boolean; Error: string }

/** A person who may be added to the alerts: active, confirmed, with the right to view errors. */
export type ErrorCandidate = { UserID: string; FirstName: string; LastName: string; Email: string }

export function listErrorCandidates(search: string): Promise<{ Items: ErrorCandidate[]; Total: number }> {
  return apiGet<{ Items: ErrorCandidate[]; Total: number }>(`/api/admin/errors/settings/candidates?${new URLSearchParams({ search })}`)
}

export function getErrorSettings(): Promise<ErrorSettings> {
  return apiGet<ErrorSettings>("/api/admin/errors/settings").then((s) => ({ ...s, Emails: s.Emails ?? [], TelegramChats: s.TelegramChats ?? [] }))
}

export function saveErrorSettings(input: ErrorSettingsInput): Promise<ErrorSettings> {
  return apiPut<ErrorSettings>("/api/admin/errors/settings", input).then((s) => ({ ...s, Emails: s.Emails ?? [], TelegramChats: s.TelegramChats ?? [] }))
}

export function sendErrorTest(): Promise<TestResult[]> {
  return apiPost<{ Results: TestResult[] }>("/api/admin/errors/settings/test", {}).then((r) => r.Results ?? [])
}

/** Server-sent stream: "error-group" events and a heartbeat. Nothing is replayed. */
export const errorStreamUrl = (): string | null => (apiOrigin ? `${apiOrigin}/api/admin/errors/stream` : null)

export type ErrorStreamEvent = { Group: ErrorGroup; Sample: ErrorSample | null; New: boolean }

export type BulkErrorAction = "resolve" | "ignore" | "reopen"
export type BulkErrorResult = { GroupID: string; Ok: boolean; Code?: string; Error?: string }

/** POST /api/admin/errors/bulk/{resolve|ignore|reopen} {GroupIDs} (1..200): one result per group, in request order. */
export async function bulkErrorGroups(action: BulkErrorAction, ids: string[]): Promise<BulkErrorResult[]> {
  const res = await apiPost<{ Results?: BulkErrorResult[] }>(`/api/admin/errors/bulk/${action}`, { GroupIDs: ids })
  return res.Results ?? []
}
