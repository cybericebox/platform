// Roles, grants and groups of the access model (backend /access/*). A right is an action on an object, a role a named set
// of rights stored as data; the server decides everything, the panel only shows and asks.
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/api/client"

export type ObjectClass = "platform" | "event" | "module"
export type RightInfo = { Right: string; Object: ObjectClass; Section: string; AllOnly: boolean; Requires: string[]; SecondFactor: boolean; Dangerous: boolean }
export type Held = { Name?: string; Active: string[]; Inactive: string[] }
export type Mine = {
  All: Held
  Events: Record<string, Held>
  Modules: Record<string, Held>
  Own: { ID: string; Role: string; EventID: string | null; ModuleID: string | null }[]
}
export type RoleKind = "platform" | "event" | "module"
export type AccessRole = { Key: string; Name: string; Description: string; Kind: RoleKind; EventID: string | null; Builtin: boolean; System: boolean; Rights: string[]; HoldersPeople: number; HoldersGroups: number }
export type Grant = { ID: string; SubjectType: "user" | "group"; SubjectID: string; SubjectName: string; SubjectEmail: string; Role: string; ExpiresAt: string | null }
export type PersonGrant = {
  ID: string; EventID: string | null; ModuleID: string | null; ObjectName: string; Role: string; RoleName: string
  ExpiresAt: string | null; GrantedAt: string; GroupID: string | null; GroupName: string
}
/** Roles: the keys of the roles the group holds now, on anything. */
export type Group = { ID: string; Name: string; Description: string; MemberCount: number; Roles: string[] | null }
export type GroupMember = { UserID: string; Email: string; FirstName: string; LastName: string; AddedAt: string }
export type GroupDetail = Group & { Members: GroupMember[] | null }
export type GroupGrant = { ID: string; Scope: string; EventID: string | null; ModuleID: string | null; ObjectName: string; Role: string; RoleName: string; ExpiresAt: string | null }
/** Action: grant, revoke, update (the end), invite, invite.withdraw, role.create/update/delete, group.* and member.*. */
export type JournalEntry = {
  ID: number; At: string; ActorID: string | null; ActorName: string; Action: string; Scope: string
  EventID: string | null; ModuleID: string | null; ObjectName: string
  SubjectType: string; SubjectID: string | null; SubjectName: string; SubjectEmail?: string; ObjectDeleted?: boolean; GroupID: string | null; GroupName: string; Role: string; RoleName: string; Reason: string
  /** The rights a change of a role added and took away. */
  AddedRights: string[] | null; RemovedRights: string[] | null
}
export type JournalFilter = { eventID?: string; moduleID?: string; personIDs?: string[]; roles?: string[]; before?: number; pageSize?: number }

const id = encodeURIComponent

export const getMyAccess = () => apiGet<Mine>("/api/access/me")
export const getRights = () => apiGet<RightInfo[]>("/api/access/rights")
export const listRoles = () => apiGet<AccessRole[]>("/api/access/roles")
export const createRole = (role: { Name: string; Description: string; Kind: RoleKind; Rights: string[] }) => apiPost<AccessRole>("/api/access/roles", role)
export const updateRole = (key: string, role: { Name: string; Description: string; Kind: RoleKind; Rights: string[] }) => apiPatch<AccessRole>(`/api/access/roles/${id(key)}`, role)
export const deleteRole = (key: string) => apiDelete<void>(`/api/access/roles/${id(key)}`)
export const listGrants = () => apiGet<Grant[]>("/api/access/grants")
export const giveRole = (grant: { SubjectType: "user" | "group"; SubjectID: string; Role: string; ExpiresAt: string | null }) =>
  apiPost<{ ID: string }>("/api/access/grants", grant)
/** Takes a role back; a grant on an event goes through the event's own route. */
export const takeGrant = (grantID: string, eventID?: string | null, moduleID?: string | null) =>
  apiDelete<void>(eventID ? `/api/events/${id(eventID)}/manage/grants/${id(grantID)}`
    : moduleID ? `/api/exercises/${id(moduleID)}/grants/${id(grantID)}`
    : `/api/access/grants/${id(grantID)}`)
export const listPersonGrants = (userID: string) => apiGet<PersonGrant[]>(`/api/users/${id(userID)}/grants`)

/** The groups; with people only the ones any of them is in. */
export const listGroups = (memberIDs: string[] = []) => apiGet<Group[]>(`/api/access/groups${memberIDs.length ? `?${memberIDs.map((member) => `member=${id(member)}`).join("&")}` : ""}`)
export const getGroup = (groupID: string) => apiGet<GroupDetail>(`/api/access/groups/${id(groupID)}`)
export const createGroup = (group: { Name: string; Description: string }) => apiPost<Group>("/api/access/groups", group)
export const updateGroup = (groupID: string, group: { Name: string; Description: string }) => apiPatch<Group>(`/api/access/groups/${id(groupID)}`, group)
export const archiveGroup = (groupID: string) => apiDelete<void>(`/api/access/groups/${id(groupID)}`)
export const addMember = (groupID: string, userID: string) => apiPut<void>(`/api/access/groups/${id(groupID)}/members/${id(userID)}`, {})
export const removeMember = (groupID: string, userID: string) => apiDelete<void>(`/api/access/groups/${id(groupID)}/members/${id(userID)}`)
export const listGroupGrants = (groupID: string) => apiGet<GroupGrant[]>(`/api/access/groups/${id(groupID)}/grants`)

export function listJournal(filter: JournalFilter) {
  const p = new URLSearchParams()
  if (filter.eventID) p.set("eventID", filter.eventID)
  if (filter.moduleID) p.set("moduleID", filter.moduleID)
  for (const person of filter.personIDs ?? []) p.append("personID", person)
  for (const role of filter.roles ?? []) p.append("role", role)
  if (filter.before) p.set("before", String(filter.before))
  if (filter.pageSize) p.set("pageSize", String(filter.pageSize))
  const q = p.toString()
  return apiGet<{ Entries: JournalEntry[]; More: boolean }>(`/api/access/journal${q ? `?${q}` : ""}`)
}
