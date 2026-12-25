package rbac

import "slices"

// Permission names the gate of a route: whether an anonymous caller may pass and what the audit of an action is
// called. Who may do what is decided by the rights of the roles (internal/authz/rights); the names are also what
// GET /auth/me still shows to the sites.
type Permission string

const (
	// PermAll is the wildcard permission: it covers every required permission.
	// Held only by super_admin.
	PermAll Permission = "*"

	// PermUsers is the parent that covers all users.* permissions.
	PermUsers            Permission = "users"
	PermUsersRead        Permission = "users.read"
	PermUsersRoleWrite   Permission = "users.role.write"
	PermUsersStatusWrite Permission = "users.status.write"
	PermUsersDelete      Permission = "users.delete"
	PermUsersInvite      Permission = "users.invite"

	// PermPlatformSettings is the platform.settings.* namespace parent. Held by no
	// role today (super_admin reaches platform settings via "*"); kept for the hierarchy.
	PermPlatformSettings      Permission = "platform.settings"
	PermPlatformSettingsRead  Permission = "platform.settings.read"
	PermPlatformSettingsWrite Permission = "platform.settings.write"
	PermPlatformAuditRead     Permission = "platform.audit.read"
	// PermPlatformErrors is the platform error journal parent. Held by no role: the journal (errors, 404
	// statistics, notification settings) is for super admins, who reach it via "*".
	PermPlatformErrors      Permission = "platform.errors"
	PermPlatformErrorsRead  Permission = "platform.errors.read"
	PermPlatformErrorsWrite Permission = "platform.errors.write"

	// PermNotifications is the notifications.* namespace parent. Held by no role today
	// (super_admin reaches notification management via "*"); kept for the hierarchy.
	PermNotifications Permission = "notifications"
	// Notification permissions.
	// PermNotificationsSelf covers a user's own inbox and own per-user settings.
	PermNotificationsSelf Permission = "notifications.self"
	// PermNotificationsTemplatesRead allows reading notification templates.
	PermNotificationsTemplatesRead Permission = "notifications.templates.read"
	// PermNotificationsTemplatesWrite allows creating/updating/deleting templates.
	PermNotificationsTemplatesWrite Permission = "notifications.templates.write"
	// PermNotificationsSettingsRead allows reading global notification settings.
	PermNotificationsSettingsRead Permission = "notifications.settings.read"
	// PermNotificationsSettingsWrite allows writing global notification settings.
	PermNotificationsSettingsWrite Permission = "notifications.settings.write"
	// PermNotificationsTest allows sending test notifications.
	PermNotificationsTest Permission = "notifications.test"
	// PermNotificationsBroadcast allows composing, sending and listing custom
	// platform broadcasts.
	PermNotificationsBroadcast Permission = "notifications.broadcast"
	// PermNotificationsBannersRead / Write allow listing and managing the
	// platform site banners.
	PermNotificationsBannersRead  Permission = "notifications.banners.read"
	PermNotificationsBannersWrite Permission = "notifications.banners.write"
	// PermBannersView is the optional-session read of the banners a viewer
	// sees (public: anonymous viewers get the audience "everyone" banners).
	PermBannersView Permission = "banners.view"

	// PermExercises is the exercises.* namespace parent. Held by no role today
	// (super_admin reaches the catalog via "*"); kept for the hierarchy.
	PermExercises Permission = "exercises"
	// PermExercisesRead allows reading the catalog: lists, cards, versions, files.
	PermExercisesRead Permission = "exercises.read"
	// PermExercisesWrite allows creating exercises, editing identity, saving
	// drafts and uploading files.
	PermExercisesWrite Permission = "exercises.write"
	// PermExercisesPublish allows publish/rollback/discard — deliberately
	// separate from write: editing content and releasing it are two rights.
	PermExercisesPublish Permission = "exercises.publish"
	// PermExercisesDelete allows deleting catalog entries.
	PermExercisesDelete Permission = "exercises.delete"
	// PermExercisesExport allows exporting catalog entries, including decrypted
	// secrets when requested. Reading catalog details alone does not grant it.
	PermExercisesExport Permission = "exercises.export"

	// PermExercisesElevationsRead / Write allow a platform admin to list, approve and reject the authors'
	// requests to take devices above the platform resource frame. Held by no role (super_admin via "*"): a
	// decision spends cluster capacity, so it is a platform-operator right like infrastructure.*.
	PermExercisesElevationsRead  Permission = "exercises.elevations.read"
	PermExercisesElevationsWrite Permission = "exercises.elevations.write"

	// PermEvents is the events.* namespace parent. Held by no role today
	// (super_admin reaches it via "*"), mirroring exercises.
	PermEvents Permission = "events"
	// PermEventsRead allows listing and reading events.
	PermEventsRead Permission = "events.read"
	// PermEventResultsRead permits an optional-session event result read. The
	// event configuration still decides whether a particular caller may see it.
	PermEventResultsRead Permission = "events.results.read"
	// PermEventContentRead permits an optional-session read of event landing and
	// static content. The event/page visibility remains enforced by its use case.
	PermEventContentRead Permission = "events.content.read"
	// PermEventsWrite allows creating, updating, archiving and deleting events.
	PermEventsWrite Permission = "events.write"
	// PermEventsSolutionAttemptsRead grants access to submitted answers and
	// expected flags in the privileged solution-attempt audit log.
	PermEventsSolutionAttemptsRead Permission = "events.solution-attempts.read"
	// PermEventsSolutionAttemptsWrite grants manual accept/reject/revert
	// decisions over submitted event answers.
	PermEventsSolutionAttemptsWrite Permission = "events.solution-attempts.write"

	// PermInfrastructure is the infrastructure.* namespace parent (held by no role
	// today; super_admin reaches it via "*"), mirroring exercises/events.
	PermInfrastructure Permission = "infrastructure"
	// PermInfrastructureRead allows viewing the cyber-range infrastructure
	// availability and operational telemetry (agents, laboratories, capacity).
	// This is platform-operator information, restricted to super_admin.
	PermInfrastructureRead Permission = "infrastructure.read"
	// PermInfrastructureWrite allows changing running infrastructure (recreating
	// a team stand from the admin panel). Platform-operator only: super_admin.
	PermInfrastructureWrite Permission = "infrastructure.write"

	// PermAnalytics is the analytics.* namespace parent (held by no role today;
	// super_admin reaches it via "*"), mirroring exercises/events.
	PermAnalytics Permission = "analytics"
	// PermAnalyticsRead allows the platform-level analytics: aggregate numbers
	// across events, users, the task catalog, infrastructure and mail.
	PermAnalyticsRead Permission = "analytics.read"
	// PermAnalyticsUsersRead allows the per-user rows of the users analytics
	// (individual accounts). Super_admin only, deliberately not covered by
	// analytics.read.
	PermAnalyticsUsersRead Permission = "analytics.users.read"

	// PermSelf is a flat, cross-cutting permission — not part of any resource's
	// dotted namespace (users.*, notifications.*, ...) because it isn't about a
	// resource area. It means "this caller is an authenticated ordinary user
	// acting on things scoped to their own account" (sign-out, own sessions,
	// own account/profile/avatar, own password, own Google link). Held by every
	// authenticated role; RolePublic does not hold it, so attaching
	// RequirePermission(PermSelf) to a route is sufficient on its own — no
	// separate "require authentication" middleware is needed.
	PermSelf Permission = "self"
)

func (p *Permission) String() string {
	return string(*p)
}

// publicPermissions gate the routes an anonymous caller may pass: what is visible there is decided by the event and
// its pages.
var publicPermissions = []Permission{PermEventResultsRead, PermEventContentRead, PermBannersView}

// RequireAuthentication reports whether a route behind the permission needs a session.
func (p *Permission) RequireAuthentication() bool { return !slices.Contains(publicPermissions, *p) }
