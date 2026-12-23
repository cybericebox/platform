/**
 * catalog.ts — typed client for the exercises catalog.
 *
 * Routes: GET/POST /api/exercises, GET/PATCH/DELETE /api/exercises/:id.
 * JSON PascalCase; envelope {Status,Data} unwrapped by client.ts.
 * Pagination: cursor + pageSize for existing consumers, or page + pageSize
 * with total/sort/filter options for the platform admin catalog.
 */
import { apiGet, apiPost, apiPatch, apiPut, apiDelete, apiKeepalive } from "@/api/client"
import type { CursorPage, OffsetPage } from "@/api/pagination"

const BASE = "/api/exercises"

export type ExerciseScope = "catalog" | "event"
/** Catalog access level ("none" = no event may use it); "" for event-scoped exercises. */
export type AccessLevel = "selected" | "own" | "none" | ""
export type ForkedFrom = { ExerciseID: string; ExerciseName: string; VersionID: string }
export type EventRef = { ID: string; Name: string }
/** Server-derived single status of a list item. */
export type ExerciseStatus = "none" | "draft_only" | "changed" | "published" | "archived"

/** Per-exercise rights computed by the server for the caller. */
export type ExercisePermissions = {
  CanRead: boolean
  CanEdit: boolean
  CanPublish: boolean
  CanDelete: boolean
  CanManageAccess: boolean
  CanPropose: boolean
  CanExport: boolean
}

/** What the published version is fit for: «mixed» has some tasks without a flag; "" while nothing is published. */
export type Suitability = "competition" | "mixed" | "not_for_events" | ""
export type SuitabilityFilter = Suitability

/** Ownership / scope fields shared by the list item and the card. */
export type ExerciseOwnership = {
  Scope: ExerciseScope
  OwnerEventID: string | null
  OwnerEventName: string
  OwnerEvent: EventRef | null
  AccessLevel: AccessLevel
  AccessEventIDs: string[]
  /** Names of AccessEventIDs (admins only; empty for others). */
  AccessEvents: EventRef[]
  OriginEventID: string | null
  ForkedFrom: ForkedFrom | null
  Infrastructure: boolean
  /** Some device of the published version has a browser console (access kind «terminal»): not meant for events. */
  UsesConsole: boolean
  /** An approved resource elevation: the task is marked “Resource-heavy”. */
  ResourceHeavy: boolean
  /** Absent from an older API. */
  Suitability?: Suitability
  PendingProposalID: string | null
  /** null when the server sent none (older API) — callers fall back to RBAC. */
  Permissions: ExercisePermissions | null
}

export type ExerciseListItem = ExerciseOwnership & {
  ID: string
  Name: string
  Description: string
  Tags: string[]
  HasDraft: boolean
  HasPublished: boolean
  /** null from an older API — callers derive it from HasDraft/HasPublished. */
  Status: ExerciseStatus | null
  ArchivedAt: string | null
  CreatedAt: string
  UpdatedAt: string
  /** The creator; null when the account is gone (or from an older API). */
  AuthorID: string | null
  /** First and last name of the author; "" when unknown. */
  AuthorName: string
  /** Mean level (1 elementary … 6 insane) of the first variant's subtasks; null without one. */
  AvgDifficulty: number | null
  /** Subtasks of that same first variant; null without a variant. */
  TaskCount: number | null
  /** Their names in order (the count's popover); empty without a variant or from an older API. */
  TaskNames: string[]
  /** How many variants the working copy (or else the published version) has; null without one or from an older API. */
  VariantCount: number | null
}

export type Exercise = ExerciseOwnership & {
  ID: string
  Name: string
  Description: string
  Tags: string[]
  DraftVersionID: string | null
  PublishedVersionID: string | null
  ArchivedAt: string | null
  /** Working copy differs from the published version, or nothing is published yet. */
  HasChanges: boolean
  CreatedAt: string
  CreatedBy: string | null
  AuthorName?: string // first and last name of CreatedBy; "" when unknown
  UpdatedAt: string
  UpdatedBy: string | null
  UpdatedByName?: string
  /**
   * Opaque revision of the working copy ("" when there is none): sent back unchanged with the next write of it (the
   * identity PATCH, a draft save or discard). Never parsed. DraftUpdatedAt/By/ByName: when and by whom it was last saved.
   */
  DraftRevision?: string
  DraftUpdatedAt?: string | null
  DraftUpdatedBy?: string | null
  DraftUpdatedByName?: string
}

export type ArchivedFilter = "exclude" | "only"

export type ExerciseIdentityInput = {
  Name: string
  Description: string
  Tags: string[]
}

/** Create body: OwnerEventID null → catalog (admins), else the owner event. */
export type ExerciseCreateInput = ExerciseIdentityInput & { OwnerEventID?: string | null }

export type ExerciseTagSuggestion = { Tag: string; Count: number }

/** An author of readable tasks: the name only (never the email). */
export type ExerciseAuthorSuggestion = { ID: string; Name: string; Count: number }

/** Existing tags only; an empty prefix returns the most used ones (limit: default 50, max 200). */
export async function listExerciseTags(prefix: string, limit?: number): Promise<ExerciseTagSuggestion[]> {
  const params = new URLSearchParams({ prefix })
  if (limit) params.set("limit", String(limit))
  return apiGet<ExerciseTagSuggestion[]>(`${BASE}/tags?${params}`)
}

/** Authors by use, matching the name (default 50, max 200); `ids` asks for those authors only (chip labels). */
export async function listExerciseAuthors(search: string, limit?: number, ids?: string[]): Promise<ExerciseAuthorSuggestion[]> {
  const params = new URLSearchParams({ search })
  if (limit) params.set("limit", String(limit))
  for (const id of ids ?? []) params.append("id", id)
  return (await apiGet<ExerciseAuthorSuggestion[] | null>(`${BASE}/authors?${params}`)) ?? []
}

export type ExercisesFilter = {
  search?: string
  tags?: string[]
  cursor?: string
  pageSize?: number
}

export type ScopeFilter = "catalog" | "event" | ""
export type InfrastructureFilter = "yes" | "no" | ""

export type ExercisesPageFilter = {
  search?: string
  /** Any of these tags (legacy). */
  tags?: string[]
  /** Every one of these tags. */
  withTags?: string[]
  /** None of these tags. */
  withoutTags?: string[]
  /** Any of these server statuses (published, changed, draft_only, archived, none). */
  statuses?: string[]
  authors?: string[]
  /** Rounded average difficulty level bounds 1..6, inclusive. */
  difficultyMin?: number
  difficultyMax?: number
  archived?: ArchivedFilter
  scope?: ScopeFilter
  /** Up to 100 events: catalog scope = available to any, event scope = owned by any, "" = union. */
  events?: string[]
  infrastructure?: InfrastructureFilter
  suitability?: SuitabilityFilter
  page: number
  pageSize: number
  sortBy: string
  sortDir: "asc" | "desc"
}

type RawOwnership = Partial<Omit<ExerciseOwnership, "AccessEventIDs" | "AccessEvents">> & { AccessEventIDs?: string[] | null; AccessEvents?: EventRef[] | null }
type RawExerciseListItem = Omit<ExerciseListItem, "Tags" | "ArchivedAt" | "Status" | "AuthorID" | "AuthorName" | "AvgDifficulty" | "TaskCount" | "TaskNames" | "VariantCount" | keyof ExerciseOwnership> & RawOwnership & {
  Tags: string[] | null
  ArchivedAt?: string | null
  Status?: ExerciseStatus | null
  AuthorID?: string | null
  AuthorName?: string | null
  AvgDifficulty?: number | null
  TaskCount?: number | null
  TaskNames?: string[] | null
  VariantCount?: number | null
}
export type RawExercise = Omit<Exercise, "Tags" | "ArchivedAt" | "HasChanges" | keyof ExerciseOwnership> & RawOwnership & {
  Tags: string[] | null
  ArchivedAt?: string | null
  HasChanges?: boolean
}

/** Fills the W4 ownership fields with defaults (older payloads omit them). */
export function normalizeOwnership(raw: RawOwnership): ExerciseOwnership {
  const scope: ExerciseScope = raw.Scope === "event" ? "event" : "catalog"
  return {
    Scope: scope,
    ...(raw.Suitability ? { Suitability: raw.Suitability } : {}),
    OwnerEventID: raw.OwnerEventID ?? null,
    OwnerEventName: raw.OwnerEventName || raw.OwnerEvent?.Name || "",
    OwnerEvent: raw.OwnerEvent ?? null,
    AccessLevel: scope === "event" ? "" : raw.AccessLevel ?? "",
    AccessEventIDs: raw.AccessEventIDs ?? raw.AccessEvents?.map((event) => event.ID) ?? [],
    AccessEvents: raw.AccessEvents ?? [],
    OriginEventID: raw.OriginEventID ?? null,
    ForkedFrom: raw.ForkedFrom ?? null,
    Infrastructure: raw.Infrastructure ?? false,
    UsesConsole: raw.UsesConsole ?? false,
    ResourceHeavy: raw.ResourceHeavy ?? false,
    PendingProposalID: raw.PendingProposalID ?? null,
    Permissions: raw.Permissions ?? null,
  }
}

function normalizeListItem(raw: RawExerciseListItem): ExerciseListItem {
  return {
    ...raw, ...normalizeOwnership(raw), Tags: raw.Tags ?? [], ArchivedAt: raw.ArchivedAt ?? null, Status: raw.Status ?? null,
    AuthorID: raw.AuthorID ?? null, AuthorName: raw.AuthorName ?? "", AvgDifficulty: typeof raw.AvgDifficulty === "number" ? raw.AvgDifficulty : null,
    TaskCount: typeof raw.TaskCount === "number" ? raw.TaskCount : null,
    TaskNames: raw.TaskNames ?? [],
    VariantCount: typeof raw.VariantCount === "number" ? raw.VariantCount : null,
  }
}

export function normalizeExercise(raw: RawExercise): Exercise {
  return {
    ...raw, ...normalizeOwnership(raw), Tags: raw.Tags ?? [], ArchivedAt: raw.ArchivedAt ?? null, HasChanges: raw.HasChanges ?? false,
    DraftRevision: raw.DraftRevision ?? "", DraftUpdatedAt: raw.DraftUpdatedAt ?? null, DraftUpdatedBy: raw.DraftUpdatedBy ?? null, DraftUpdatedByName: raw.DraftUpdatedByName ?? "",
  }
}

function buildListQuery(filter?: ExercisesFilter): string {
  const p = new URLSearchParams()
  if (filter?.search) p.set("search", filter.search)
  for (const tag of filter?.tags ?? []) p.append("tags", tag)
  if (filter?.cursor) p.set("cursor", filter.cursor)
  if (filter?.pageSize) p.set("pageSize", String(filter.pageSize))
  return p.toString()
}

/** GET /api/exercises?search=&tags=&cursor=&pageSize= */
export async function listExercises(filter?: ExercisesFilter): Promise<CursorPage<ExerciseListItem>> {
  const qs = buildListQuery(filter)
  const raw = await apiGet<CursorPage<RawExerciseListItem>>(qs ? `${BASE}?${qs}` : BASE)
  return {
    Items: (raw.Items ?? []).map(normalizeListItem),
    Total: raw.Total ?? 0,
    NextCursor: raw.NextCursor,
  }
}

/** Offset-page catalog for the platform admin; the cursor API remains available. */
export async function listExercisesPage(filter: ExercisesPageFilter): Promise<OffsetPage<ExerciseListItem>> {
  const p = new URLSearchParams()
  if (filter.search) p.set("search", filter.search)
  for (const tag of filter.tags ?? []) p.append("tags", tag)
  for (const tag of filter.withTags ?? []) p.append("withTag", tag)
  for (const tag of filter.withoutTags ?? []) p.append("withoutTag", tag)
  for (const status of filter.statuses ?? []) p.append("status", status)
  for (const author of filter.authors ?? []) p.append("author", author)
  if (filter.difficultyMin) p.set("difficultyMin", String(filter.difficultyMin))
  if (filter.difficultyMax) p.set("difficultyMax", String(filter.difficultyMax))
  if (filter.archived === "only") p.set("archived", "only")
  if (filter.scope) p.set("scope", filter.scope)
  for (const event of filter.events ?? []) p.append("event", event)
  if (filter.infrastructure) p.set("infrastructure", filter.infrastructure)
  if (filter.suitability) p.set("suitability", filter.suitability)
  p.set("page", String(filter.page))
  p.set("pageSize", String(filter.pageSize))
  p.set("sortBy", filter.sortBy)
  p.set("sortDir", filter.sortDir)
  const raw = await apiGet<OffsetPage<RawExerciseListItem>>(`${BASE}?${p}`)
  return { Items: (raw.Items ?? []).map(normalizeListItem), Total: raw.Total ?? 0, Page: raw.Page, PageSize: raw.PageSize }
}

/** GET /api/exercises/:id */
export async function getExercise(id: string): Promise<Exercise> {
  const raw = await apiGet<RawExercise>(`${BASE}/${id}`)
  return normalizeExercise(raw)
}

/** POST /api/exercises — OwnerEventID omitted/null creates a catalog exercise. */
export async function createExercise(input: ExerciseCreateInput): Promise<Exercise> {
  const raw = await apiPost<RawExercise>(BASE, input)
  return normalizeExercise(raw)
}

/** POST /api/exercises/:id/duplicate — a new closed module with a draft of this one, under the given name. */
export async function duplicateExercise(id: string, name: string): Promise<Exercise> {
  const raw = await apiPost<RawExercise>(`${BASE}/${encodeURIComponent(id)}/duplicate`, { Name: name })
  return normalizeExercise(raw)
}

/**
 * PATCH /api/exercises/:id — the identity lives in the working copy: `revision` is the card's DraftRevision the edit
 * started from ("" when it had none); a stale one is refused with 409 (70922). The answer carries the new DraftRevision.
 */
export async function updateExercise(id: string, input: ExerciseIdentityInput, revision: string): Promise<Exercise> {
  const raw = await apiPatch<RawExercise>(`${BASE}/${id}`, { ...input, Revision: revision })
  return normalizeExercise(raw)
}

/** DELETE /api/exercises/:id */
export function deleteExercise(id: string): Promise<void> {
  return apiDelete<void>(`${BASE}/${id}`)
}

/** PATCH /api/exercises/:id with keepalive — only for pagehide. */
export function updateExerciseKeepalive(id: string, input: ExerciseIdentityInput, revision: string): boolean {
  return apiKeepalive("PATCH", `${BASE}/${id}`, { ...input, Revision: revision })
}

/** POST /api/exercises/:id/archive — idempotent. */
export async function archiveExercise(id: string): Promise<Exercise> {
  return normalizeExercise(await apiPost<RawExercise>(`${BASE}/${id}/archive`, {}))
}

/** POST /api/exercises/:id/unarchive — idempotent. */
export async function unarchiveExercise(id: string): Promise<Exercise> {
  return normalizeExercise(await apiPost<RawExercise>(`${BASE}/${id}/unarchive`, {}))
}

export type ExerciseUsageEvent = { ID: string; Name: string; Archived: boolean }
export type ExerciseUsage = { Events: ExerciseUsageEvent[] }

/** GET /api/exercises/:id/usage — distinct events where any version is attached. */
export async function getExerciseUsage(id: string): Promise<ExerciseUsage> {
  const raw = await apiGet<{ Events: ExerciseUsageEvent[] | null } | null>(`${BASE}/${id}/usage`)
  return { Events: raw?.Events ?? [] }
}

export type AccessInput = { AccessLevel: Exclude<AccessLevel, "">; EventIDs: string[] }

/** PUT /api/exercises/:id/access — admins, catalog exercises only. */
export async function setExerciseAccess(id: string, input: AccessInput): Promise<Exercise> {
  const body: AccessInput = { AccessLevel: input.AccessLevel, EventIDs: input.AccessLevel === "selected" ? input.EventIDs : [] }
  return normalizeExercise(await apiPut<RawExercise>(`${BASE}/${id}/access`, body))
}

/** Defaults for an exercise without W4 ownership data (a plain catalog exercise). */
export const DEFAULT_OWNERSHIP: ExerciseOwnership = normalizeOwnership({})

/** One column of the user's catalog table (the frontend owns what the keys mean). */
export type StoredCatalogColumn = { key: string; visible: boolean; width?: number }

/** GET /api/exercises/preferences/catalog-columns — null until the user arranged the columns once. */
export async function getCatalogColumns(): Promise<StoredCatalogColumn[] | null> {
  return (await apiGet<StoredCatalogColumn[] | null>(`${BASE}/preferences/catalog-columns`)) ?? null
}

/** PUT /api/exercises/preferences/catalog-columns — the whole list in order. */
export async function saveCatalogColumns(columns: StoredCatalogColumn[]): Promise<void> {
  await apiPut<StoredCatalogColumn[]>(`${BASE}/preferences/catalog-columns`, columns)
}
