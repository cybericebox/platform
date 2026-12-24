/**
 * broadcasts.ts — platform custom broadcasts ("Broadcast").
 * Contract: docs/BROADCASTS.md. Keys are PascalCase, as emitted by the Go backend.
 *   POST /api/notifications/broadcasts/audience-count
 *   POST /api/notifications/broadcasts
 *   GET  /api/notifications/broadcasts?limit&cursor
 *   GET  /api/notifications/broadcasts/:id[/deliveries?limit&offset]
 */
import type { EmailBodyBlock } from '@/components/notifications/editor/emailBlocks'
import type { CursorPage } from '@/api/pagination'
import { apiGet, apiPost } from '@/api/client'

const BASE = '/api/notifications/broadcasts'

export type BroadcastChannel = 'email' | 'in_app'
export type BroadcastStatus = 'sending' | 'done' | 'failed' | 'canceled'
export type PlatformAudienceKind = 'all' | 'filter' | 'users'
/** Whom of the chosen events: the approved participants, the event's team, or both. */
export type EventPart = 'participants' | 'staff' | 'everyone'

export type BroadcastAudience = {
  Kind: PlatformAudienceKind | string
  Roles?: string[]
  UserIDs?: string[]
  TeamIDs?: string[]
  /** Kind "filter": the fields narrow each other, the values of one field add up; an empty field does not narrow. */
  EventIDs?: string[]
  EventPart?: EventPart
  GroupIDs?: string[]
  /** Signed in within so many days; 0: whenever. */
  ActiveDays?: number
  /** Names of what the filter holds, in answers only. */
  EventNames?: string[]
  GroupNames?: string[]
  RoleNames?: string[]
}

export type Broadcast = {
  ID: string
  ScopeEventID: string | null
  EventName: string
  CreatedBy: string
  CreatedByName: string
  Channels: BroadcastChannel[]
  Subject: string
  Preheader: string
  EmailBody: EmailBodyBlock[] | null
  EmailStyling: Record<string, unknown> | null
  InAppTitle: string
  InAppBody: string
  InAppLink: string
  Audience: BroadcastAudience
  RecipientCount: number
  SentCount: number
  FailedCount: number
  /** Recipients whose letter was deliberately not sent (a reserved domain); not part of SentCount. Older backends send none. */
  SkippedCount?: number
  Status: BroadcastStatus
  CreatedAt: string
  FinishedAt: string | null
}

export type SendBroadcastInput = {
  Channels: BroadcastChannel[]
  Subject: string
  Preheader: string
  EmailBody: EmailBodyBlock[]
  EmailStyling: Record<string, unknown>
  InAppTitle: string
  InAppBody: string
  InAppLink: string
  Audience: BroadcastAudience
}

export type BroadcastDelivery = {
  DispatchID: string
  RecipientUserID: string
  RecipientEmail: string
  DispatchStatus: string
  Channel: string
  TargetStatus: string
  Error: string
}

/** Variables available in a platform broadcast (event_* are empty on the platform). */
export const BROADCAST_VARIABLES = ['user_name', 'user_first_name', 'user_last_name', 'user_email', 'event_name', 'event_url'] as const

export function broadcastAudienceCount(audience: BroadcastAudience, signal?: AbortSignal): Promise<{ Count: number }> {
  return apiPost<{ Count: number }>(`${BASE}/audience-count`, { Audience: audience }, signal ? { signal } : undefined)
}

export function sendBroadcast(input: SendBroadcastInput): Promise<Broadcast> {
  return apiPost<Broadcast>(BASE, input)
}

export function listBroadcasts(params: { limit: number; cursor?: string | null }): Promise<CursorPage<Broadcast>> {
  const query = new URLSearchParams({ limit: String(params.limit) })
  if (params.cursor) query.set('cursor', params.cursor)
  return apiGet<CursorPage<Broadcast>>(`${BASE}?${query.toString()}`)
}

/** The offset mode: page, pageSize, search, status (sending|done|failed|canceled), sortBy (subject|channels|audience|recipients|delivered|failed|status|author|created), sortDir. */
export function listBroadcastsPage(params: { page: number; pageSize: number; search: string; statuses: string[]; sortBy: string; sortDir: 'asc' | 'desc' }): Promise<{ Items?: Broadcast[] | null; Total?: number }> {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize), sortBy: params.sortBy, sortDir: params.sortDir })
  if (params.search) query.set('search', params.search)
  for (const status of params.statuses) query.append('status', status)
  return apiGet(`${BASE}?${query.toString()}`)
}

export function getBroadcast(id: string): Promise<Broadcast> {
  return apiGet<Broadcast>(`${BASE}/${encodeURIComponent(id)}`)
}

export type DeliveryStatus = 'error' | 'done' | 'waiting'
export type DeliveriesPage = { Items?: BroadcastDelivery[] | null; Total?: number; Page?: number; PageSize?: number }

/** GET /api/notifications/broadcasts/:id/deliveries: a page {Items, Total, Page, PageSize}, filtered by status. */
export function listBroadcastDeliveries(id: string, params: { page: number; pageSize: number; status?: DeliveryStatus | '' }): Promise<DeliveriesPage> {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) })
  if (params.status) query.set('status', params.status)
  return apiGet<DeliveriesPage>(`${BASE}/${encodeURIComponent(id)}/deliveries?${query}`)
}

/** The CSV of the deliveries (BOM, formulas neutralised); the same status filter as the list. */
export const broadcastDeliveriesExportPath = (id: string, status?: DeliveryStatus | '') =>
  `${BASE}/${encodeURIComponent(id)}/deliveries/export${status ? `?status=${status}` : ''}`

/** POST /api/notifications/broadcasts/:id/cancel: stops a broadcast that is still sending; the queued recipients still get their message. */
export function cancelBroadcast(id: string): Promise<Broadcast> {
  return apiPost<Broadcast>(`${BASE}/${encodeURIComponent(id)}/cancel`, {})
}
