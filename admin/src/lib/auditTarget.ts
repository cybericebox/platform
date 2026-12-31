import type { AuditTarget } from "@/api/auditLog"
import { exercisesOrigin } from "@/lib/origins"

const PAGES: Record<string, string> = {
  event: "/events/detail", user: "/users/detail", group: "/access/groups/detail", broadcast: "/notifications/broadcasts/detail",
}
const LISTS: Record<string, string> = { agent: "/laboratory/clusters", "test-lab": "/laboratory/stands?tab=testLabs" }

/** The page of an object of the journal; none when it has no page of its own or is gone. */
export function auditTargetLink(target: AuditTarget): { href: string; external?: boolean } | null {
  if (!target.Exists) return null
  const id = encodeURIComponent(target.ID)
  if (PAGES[target.Kind]) return { href: `${PAGES[target.Kind]}?id=${id}` }
  if (target.Kind === "role") return { href: `/access/role?key=${id}` }
  if (LISTS[target.Kind]) return { href: LISTS[target.Kind] }
  if (target.Kind === "exercise") return { href: `${exercisesOrigin.replace(/\/$/, "")}/detail?id=${id}`, external: true }
  return null
}
