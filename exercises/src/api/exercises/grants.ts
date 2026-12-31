/**
 * grants.ts — who may use a catalog module (its author gives the access).
 *
 * GET/POST /api/exercises/:id/grants, PATCH/DELETE /api/exercises/:id/grants/:grantID, PUT /api/exercises/:id/owner.
 * The server says what the caller may do: the flags of each row and the permissions of the module.
 */
import type { PersonPick } from "@/api/people"
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/api/client"

/** The roles the dialog gives; each one includes the previous and all let one add the module to an event. */
export const MODULE_ROLES = ["module_uses", "catalog_reader", "catalog_editor"] as const
export type ModuleRole = (typeof MODULE_ROLES)[number]
/** The author of the module: shown, never chosen. */
export const OWNER_ROLE = "module_owner"

export const ERR_NO_ACCOUNT = 34218

export type ModuleGrant = {
  ID: string
  SubjectType: "user" | "group"
  SubjectID: string
  /** Empty (with the email) for a reader who may not see personal data. */
  SubjectName: string
  SubjectEmail: string
  Role: string
  ExpiresAt: string | null
  /** In how many events this person (or a member of this group) has the module connected. */
  AttachedEvents: number
  GrantedByName: string
  /** «May give access» stands beside this editor grant. */
  MayShare: boolean
  /** What the caller may do with the row: change the level, take it back, switch «May give access». */
  CanChange: boolean
  CanRemove: boolean
  CanShare: boolean
}

export type ModuleGrantInput = ({ SubjectType: "user"; Email: string } | { SubjectType: "user"; SubjectID: string } | { SubjectType: "group"; SubjectID: string }) & {
  Role: ModuleRole
  ExpiresAt: string | null
  MayShare?: boolean
}

export type GroupOption = { ID: string; Name: string }

const base = (moduleId: string) => `/api/exercises/${encodeURIComponent(moduleId)}`

export async function listModuleGrants(moduleId: string): Promise<ModuleGrant[]> {
  return (await apiGet<ModuleGrant[] | null>(`${base(moduleId)}/grants`)) ?? []
}

export async function giveModuleAccess(moduleId: string, input: ModuleGrantInput): Promise<void> {
  await apiPost(`${base(moduleId)}/grants`, input)
}

/** Another role is another grant: the answer carries the id to use from now on. */
export async function changeModuleRole(moduleId: string, grantId: string, role: ModuleRole): Promise<string> {
  return (await apiPatch<{ ID: string }>(`${base(moduleId)}/grants/${encodeURIComponent(grantId)}`, { Role: role })).ID
}

/** Switches «May give access» beside «Editor» (the author). */
export async function changeModuleShare(moduleId: string, grantId: string, mayShare: boolean): Promise<string> {
  return (await apiPatch<{ ID: string }>(`${base(moduleId)}/grants/${encodeURIComponent(grantId)}`, { MayShare: mayShare })).ID
}

export async function takeModuleAccess(moduleId: string, grantId: string): Promise<void> {
  await apiDelete(`${base(moduleId)}/grants/${encodeURIComponent(grantId)}`)
}

/** Hands the module over (its author), or names one for a module left without an author (full access). */
export async function setModuleAuthor(moduleId: string, person: PersonPick): Promise<void> {
  await apiPut(`${base(moduleId)}/owner`, person)
}

/** Refused to everybody who may not see the groups. */
export async function listGroupOptions(): Promise<GroupOption[]> {
  return ((await apiGet<GroupOption[] | null>("/api/access/groups")) ?? []).map(({ ID, Name }) => ({ ID, Name }))
}
