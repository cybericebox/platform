// An entry of the audit log in words: what was done (a noun, so it fits everybody) and with what. The words come from
// the permission, the method and the route the server keeps; the raw values stay in the details of the row.

const ROUTE_VERBS: Record<string, string> = {
  export: "export", "export.csv": "export", "report.csv": "export", preview: "preview", "audience-count": "preview", test: "check", check: "check", validate: "check", "solve-check": "check", publish: "publish",
  archive: "archive", unarchive: "restore", restore: "restore", rollback: "restore", resend: "send", send: "send", cancel: "cancel", start: "start", stop: "stop", finish: "stop", terminate: "stop",
  reset: "reset", recreate: "reset", rotate: "reset", import: "import", copy: "copy", fork: "copy", approve: "approve", reject: "reject", block: "block", unblock: "unblock", invite: "invite", invitations: "invite",
}

export function auditVerb(method: string, route: string): string {
  const last = route.replace(/\/$/, "").split("/").pop() ?? ""
  // A test stand is started from a variant and stopped by deleting it: neither is a creation or a removal.
  if (method === "POST" && last === "deploy") return "start"
  if (method === "DELETE" && route.startsWith("/api/exercises/deploys/") && !route.includes("/devices/")) return "stop"
  if (ROUTE_VERBS[last]) return ROUTE_VERBS[last]
  return method === "DELETE" ? "delete" : method === "POST" ? "create" : method === "GET" ? "view" : "update"
}

// The longest prefix wins; the route is asked before the permission, since one permission covers several places.
const ROUTE_SUBJECTS: [prefix: string, subject: string][] = [
  ["/api/settings/node-profiles", "nodeProfiles"], ["/api/mail", "mailSettings"], ["/api/settings/image-registry", "imageRegistry"], ["/api/admin/audit-log", "audit"],
  ["/api/infrastructure/agents", "agents"], ["/api/infrastructure/test-labs", "testLab"], ["/api/infrastructure/stands", "stands"], ["/api/notifications/banners", "banners"],
  ["/api/notifications/settings", "notificationSettings"], ["/api/brain", "brain"],
]
const SUBJECTS: [prefix: string, subject: string][] = [
  ["users.", "users"], ["roles.", "roles"], ["access.groups", "groups"], ["access.grants", "grants"], ["access.audit", "accessJournal"],
  ["platform.settings", "settings"], ["platform.audit", "audit"], ["platform.errors", "errors"], ["notifications.templates", "templates"], ["notifications.settings", "notificationSettings"],
  ["notifications.test", "testNotification"], ["notifications.broadcast", "broadcast"], ["notifications.banners", "banners"], ["analytics", "analytics"], ["infrastructure", "infrastructure"],
  ["events.staff", "eventStaff"], ["events.owner", "eventOwner"], ["events", "event"], ["exercises.elevations", "elevations"], ["exercises.audiences", "moduleAccess"], ["exercises.testlab", "testLab"], ["exercises", "module"],
  ["cyberbrain", "brain"],
  // The rights of the current model; the ones above name the entries made before it.
  ["roles.grant", "grants"], ["groups.", "groups"], ["audit.", "audit"], ["errors.", "errors"], ["settings.", "settings"], ["mail.", "mailSettings"], ["templates.", "templates"], ["broadcast.", "broadcast"],
  ["infra.agents", "agents"], ["infra.", "infrastructure"], ["brain.", "brain"], ["module.access", "moduleAccess"], ["module.elevation", "elevations"], ["module.", "module"],
  ["event.limits", "eventLimits"], ["event.answers", "attempts"], ["event.fairplay", "fairplay"], ["event.results", "scoreboard"], ["event.mail", "mailSettings"],
  ["event.settings", "eventSettings"], ["event.pages", "eventPages"], ["event.participants", "participants"], ["event.teams", "teams"], ["event.forms", "forms"], ["event.requirements", "forms"],
  ["event.tasks", "eventModules"], ["event.exercises", "eventModules"], ["event.run", "eventRun"], ["event.attempts", "attempts"], ["event.verdicts", "attempts"], ["event.scoreboard", "scoreboard"], ["event.labs", "stands"],
  ["event.registry", "imageRegistry"], ["event.comms", "eventComms"], ["event.stats", "analytics"], ["event.export", "analytics"], ["event.staff", "eventStaff"], ["event.owner", "eventOwner"], ["event", "event"],
  ["self", "ownAccount"],
]
const find = (list: [string, string][], value: string) => list.filter(([prefix]) => value.startsWith(prefix)).sort((a, b) => b[0].length - a[0].length)[0]?.[1]

export function auditSubject(permission: string, route: string): string {
  // The test stands of the catalogue: their routes carry the right of the person's own things.
  if (route.startsWith("/api/exercises/deploys") || route.startsWith("/api/exercises/test-labs") || route.endsWith("/deploy")) return "testLab"
  return find(ROUTE_SUBJECTS, route) ?? find(SUBJECTS, permission) ?? "other"
}

export type AuditOutcome = "done" | "refused" | "notDone" | "failed"
export function auditOutcome(status: number): AuditOutcome {
  return status >= 500 ? "failed" : status === 401 || status === 403 ? "refused" : status >= 400 ? "notDone" : "done"
}
