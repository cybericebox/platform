import type { AccessRole, RightInfo, RoleKind } from "@/api/access"
import { t } from "@/i18n/t"

// The ready-made roles keep their seeded English names on the server; a name nobody changed is shown translated.
const SEEDED: Record<string, string> = {
  super_admin: "Full access", admin: "Administrator", admin_viewer: "Observer", sysadmin: "Infrastructure", support: "Support",
  event_owner: "Owner", event_manager: "Manager", event_moderator: "Moderator", event_jury: "Jury", event_teams: "Teams",
  event_content: "Content", event_lab_operator: "Labs", event_communications: "Communications", event_observer: "Observer",
  event_analyst: "Analyst", event_task_author: "Module author", module_uses: "Uses", catalog_reader: "Reads", catalog_author: "Author",
  catalog_editor: "Editor", module_export: "Export", module_owner: "Module owner", catalog_manager: "Catalog owner", cyberbrain_user: "Cyber Brain",
}

export const SEEDED_ROLES: ReadonlySet<string> = new Set(Object.keys(SEEDED))

export function roleName(key: string, name?: string): string {
  return SEEDED[key] && (!name || name === SEEDED[key]) ? t(`admin.access.preset.${key}`) : name || key
}

export const rightLabel = (right: string) => t(`admin.access.right.${right.replaceAll(".", "_")}`)

// The blocks of the role page, in order, by the beginning of the right's name.
const BLOCKS: [block: string, prefixes: string[]][] = [
  ["people", ["users."]],
  ["access", ["roles.", "groups."]],
  ["journals", ["audit.", "errors."]],
  ["settings", ["settings."]],
  ["notifications", ["mail.", "templates.", "broadcast."]],
  ["analytics", ["analytics."]],
  ["infrastructure", ["infra.", "brain."]],
  ["eventPages", ["event.pages.", "event.forms."]],
  ["eventPeople", ["event.participants.", "event.teams."]],
  ["eventTasks", ["event.tasks."]],
  ["eventResults", ["event.attempts.", "event.answers.", "event.verdicts.", "event.fairplay.", "event.results."]],
  ["eventStands", ["event.labs.", "event.registry."]],
  ["eventComms", ["event.comms.", "event.mail."]],
  ["eventStats", ["event.stats."]],
  ["eventStaff", ["event.staff."]],
  ["event", ["event."]],
  ["modules", ["module."]],
]
// The order on screen: the event as a whole comes before its parts.
const ORDER = ["people", "access", "journals", "settings", "notifications", "analytics", "infrastructure",
  "event", "eventPages", "eventPeople", "eventTasks", "eventResults", "eventStands", "eventComms", "eventStats", "eventStaff", "modules"]

export function blockOf(right: string): string {
  return BLOCKS.find(([, prefixes]) => prefixes.some((prefix) => right.startsWith(prefix)))?.[0] ?? "event"
}

/** The rights by block, in the order of the screen. */
export function groupRights(rights: RightInfo[]): { block: string; rights: RightInfo[] }[] {
  return ORDER.map((block) => ({ block, rights: rights.filter((r) => blockOf(r.Right) === block) })).filter((group) => group.rights.length > 0)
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

/** Roles to offer on everything: the ones given to an owner are set on the event or the module itself. */
export const givenOnEverything = (role: AccessRole) => role.Key !== "event_owner" && role.Key !== "module_owner" && !role.EventID
