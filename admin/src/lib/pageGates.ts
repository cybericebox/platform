import type { AccessState } from "@/lib/access"

/** What lets a person into a page: the right of the access model, and the permission an older server decides by. */
export type Need = { right: string; perm?: string }
export type Gate = { needs: Need[]; message?: string }
export type Verdict = "loading" | "open" | "sleeping" | "closed"

const infra = { right: "infra.view", perm: "infrastructure.read" }
const settings = { right: "settings.view", perm: "platform.settings.read" }
const analytics = { needs: [{ right: "analytics.view", perm: "analytics.read" }] }
const templates = { needs: [{ right: "templates.view", perm: "notifications.templates.read" }] }
const broadcasts = { needs: [{ right: "broadcast.view", perm: "notifications.broadcast" }] }

/** Every page of the panel that a right guards, by its address. A longer address stands before the one it begins with. */
export const PAGE_GATES: Record<string, Gate> = {
  "/users": { needs: [{ right: "users.view", perm: "users.read" }] },
  "/access/groups": { needs: [{ right: "groups.manage" }] },
  "/access": { needs: [{ right: "roles.view" }] },
  "/laboratory/clusters": { needs: [infra, settings], message: "admin.labs.noAccess" },
  "/laboratory/stands": { needs: [infra], message: "admin.labs.noAccess" },
  "/laboratory/resources": { needs: [infra], message: "admin.labs.noAccess" },
  "/laboratory/requests": { needs: [{ right: "module.elevation.decide", perm: "exercises.elevations.read" }, { right: "infra.operate", perm: "infrastructure.write" }], message: "admin.elevations.noAccess" },
  "/settings/mail": { needs: [{ right: "mail.view", perm: "platform.settings.read" }], message: "admin.settings.noAccess" },
  "/settings/tasks": { needs: [settings], message: "admin.settings.noAccess" },
  "/settings/retention": { needs: [settings], message: "admin.settings.noAccess" },
  "/cyber-brain": { needs: [{ right: "brain.connection", perm: "brain.connection" }], message: "admin.brain.noAccess" },
  "/logs/errors": { needs: [{ right: "errors.view", perm: "platform.errors.read" }], message: "admin.errors.noAccess" },
  "/logs/audit": { needs: [{ right: "audit.view", perm: "platform.audit.read" }], message: "admin.audit.noAccess" },
  "/notifications/broadcasts/new": { needs: [{ right: "broadcast.send", perm: "notifications.broadcast" }] },
  "/notifications/broadcasts": broadcasts,
  "/notifications/banners": { needs: [{ right: "broadcast.view", perm: "notifications.banners.read" }] },
  "/notifications/templates/custom": { needs: [{ right: "templates.view", perm: "notifications.broadcast" }, { right: "broadcast.send", perm: "notifications.broadcast" }] },
  "/notifications/templates": templates,
  "/notifications/journal": { needs: [{ right: "mail.view", perm: "notifications.templates.read" }] },
  "/notifications/settings": { needs: [{ right: "templates.view", perm: "notifications.settings.read" }] },
  "/analytics": analytics,
}

/** Pages anyone in the panel may open: they ask only for what the person holds, or the server scopes the answer. */
export const OPEN_PAGES = ["/", "/dashboard", "/events", "/events/detail", "/notifications"]

export function gateOf(pathname: string): Gate | null {
  const here = pathname.replace(/\/$/, "") || "/"
  let best = ""
  for (const prefix of Object.keys(PAGE_GATES)) if ((here === prefix || here.startsWith(prefix + "/")) && prefix.length > best.length) best = prefix
  return best ? PAGE_GATES[best] : null
}

/** A sleeping right (no second factor yet) asks for nothing: the server would refuse. */
export function verdict(needs: Need[], access: Pick<AccessState, "status" | "mine">, can: (perm: string) => boolean): Verdict {
  if (access.status === "loading") return "loading"
  const mine = access.status === "ready" ? access.mine : null
  if (!mine) return needs.some((need) => need.perm && can(need.perm)) ? "open" : "closed"
  if (needs.some((need) => mine.All.Active.includes(need.right))) return "open"
  return needs.some((need) => mine.All.Inactive.includes(need.right)) ? "sleeping" : "closed"
}
