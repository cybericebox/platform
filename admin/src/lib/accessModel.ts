import { getLocale } from "@/lib/language"
import type { AccessRole, RightInfo, RoleKind } from "@/api/access"
import { t } from "@/i18n/t"

// The ready-made roles keep their seeded English names on the server; a name nobody changed is shown translated.
const SEEDED: Record<string, string> = {
  super_admin: "Full access", admin: "Administrator", admin_viewer: "Observer", sysadmin: "Infrastructure", support: "Support",
  event_owner: "Owner", event_manager: "Manager", event_moderator: "Moderator", event_jury: "Jury", event_teams: "Teams",
  event_content: "Content", event_lab_operator: "Labs", event_communications: "Communications", event_observer: "Observer",
  event_analyst: "Analyst", event_task_author: "Module author", module_uses: "Uses", catalog_reader: "Reads", catalog_author: "Author",
  catalog_editor: "Editor", module_export: "Export", module_owner: "Module author", module_share: "Can give access", catalog_manager: "Catalog owner", cyberbrain_user: "Cyber Brain",
}

// A role the server seeds under another English name than the one above.
const ALSO_SEEDED: Record<string, string> = { module_owner: "Module owner" }

export const SEEDED_ROLES: ReadonlySet<string> = new Set(Object.keys(SEEDED))

const KIND_ORDER = ["platform", "event", "module"]
const SEEDED_ORDER = Object.keys(SEEDED)

/** The roles of the platform first, then of events, then of modules; the ready-made ones in their usual order, the rest by name. */
export function sortRoles<R extends { Key: string; Name: string; Kind: string }>(roles: readonly R[]): R[] {
  const place = (role: R) => (SEEDED_ORDER.indexOf(role.Key) + 1) || SEEDED_ORDER.length + 1
  return [...roles].sort((a, b) => KIND_ORDER.indexOf(a.Kind) - KIND_ORDER.indexOf(b.Kind) || place(a) - place(b) || a.Name.localeCompare(b.Name, getLocale()))
}

export function roleName(key: string, name?: string): string {
  return SEEDED[key] && (!name || name === SEEDED[key] || name === ALSO_SEEDED[key]) ? t(`admin.access.preset.${key}`) : name || key
}

export const rightLabel = (right: string) => t(`admin.access.right.${right.replaceAll(".", "_")}`)

// The sections of the role page in the order of the screen; the server says which section a right is in.
const ORDER = ["people", "roles", "journals", "settings", "messages", "analytics", "infrastructure", "brain",
  "event", "eventSettings", "pages", "forms", "participants", "teams", "tasks", "judging", "labs", "communications", "staff", "modules"]

/** The rights by section, in the order of the screen; a section this panel does not know yet stands last. */
export function groupRights(rights: RightInfo[]): { block: string; rights: RightInfo[] }[] {
  const sections = [...ORDER, ...new Set(rights.map((r) => r.Section).filter((section) => !ORDER.includes(section)))]
  return sections.map((block) => ({ block, rights: rights.filter((r) => r.Section === block) })).filter((group) => group.rights.length > 0)
}

export function fitsKind(right: RightInfo, kind: RoleKind): boolean {
  if (kind === "platform") return true
  if (right.AllOnly) return false
  return kind === "event" ? right.Object !== "platform" : right.Object === "module"
}

/** The set with a right switched on together with everything it requires. */
export function withRight(set: ReadonlySet<string>, right: string, catalogue: RightInfo[]): Set<string> {
  const next = new Set(set)
  const add = (name: string) => {
    if (next.has(name)) return
    next.add(name)
    catalogue.find((r) => r.Right === name)?.Requires.forEach(add)
  }
  add(right)
  return next
}

/** The set with a right switched off together with everything that requires it. */
export function withoutRight(set: ReadonlySet<string>, right: string, catalogue: RightInfo[]): Set<string> {
  const next = new Set(set)
  const drop = (name: string) => {
    if (!next.delete(name)) return
    catalogue.filter((r) => r.Requires.includes(name)).forEach((r) => drop(r.Right))
  }
  drop(right)
  return next
}

/** Nobody gives a right they do not hold. Full access stores no rights: it is every right of the catalogue. */
export function mayGive(role: AccessRole, held: ReadonlySet<string>, catalogue: RightInfo[]): boolean {
  return (role.Builtin ? catalogue.map((r) => r.Right) : role.Rights).every((right) => held.has(right))
}

/** Whether a role carries a right; full access carries every one. */
export const carries = (role: AccessRole | undefined, right: string) => !!role && (role.Builtin || role.Rights.includes(right))

/** Roles to offer on everything: the ones given to an owner are set on the event or the module itself. */
export const givenOnEverything = (role: AccessRole) => role.Key !== "event_owner" && role.Key !== "module_owner" && !role.EventID
