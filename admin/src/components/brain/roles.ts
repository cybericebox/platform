import type { BrainRoleGroup, BrainRoleInfo, Localized } from "@/api/brain"
import { t } from "@/i18n/t"
import { getLang } from "@/lib/language"

// The roles and everything said about them come from the connected Cyber Brain; the panel names none of them.

/** The text in the language of the page, else in English, else the fallback. */
export const localized = (text: Localized | undefined, fallback: string) => text?.[getLang()] || text?.en || fallback

export const roleName = (roles: readonly BrainRoleInfo[], key: string) => localized(roles.find((role) => role.Key === key)?.Title, key)

/** What works while the role has no model of its own. */
export function unsetLine(roles: readonly BrainRoleInfo[], role: BrainRoleInfo): string {
  if (role.StandIn === "main_model") return t("admin.brain.seat.unset.main")
  if (role.StandIn === "left_out") return t("admin.brain.seat.unset.off")
  if (role.StandIn === "other_role") return t("admin.brain.seat.unset.other", { name: roleName(roles, role.StandInRole) })
  return t("admin.brain.seat.unset.plain")
}

/** The roles by their group, both in the order the brain gives; one of no known group comes last, without a heading. */
export function grouped(roles: readonly BrainRoleInfo[], groups: readonly BrainRoleGroup[]): { group: BrainRoleGroup | null; roles: BrainRoleInfo[] }[] {
  const known = new Set(groups.map((group) => group.Key))
  return [...groups, null].map((group) => ({ group, roles: roles.filter((role) => (group ? role.Group === group.Key : !known.has(role.Group))) })).filter((one) => one.roles.length > 0)
}
