package exercise_test

import (
	"slices"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// roleHolds is the access of the fakes of these tests, by the role of the session: what a real caller may do is decided
// by their rights, which the use case checks.
func roleHolds(role rbac.Role, permission rbac.Permission) bool {
	own := []rbac.Permission{rbac.PermSelf, rbac.PermNotificationsSelf}
	switch role {
	case rbac.RoleSuperAdmin:
		return true
	case rbac.RoleAdmin:
		return slices.Contains(append(own, rbac.PermExercisesRead, rbac.PermExercisesWrite, rbac.PermExercisesPublish,
			rbac.PermExercisesDelete, rbac.PermExercisesExport, rbac.PermEventsRead, rbac.PermEventsWrite), permission)
	case rbac.RoleAdminViewer:
		return slices.Contains(append(own, rbac.PermExercisesRead, rbac.PermEventsRead), permission)
	}
	return role == rbac.RoleUser && slices.Contains(own, permission)
}
