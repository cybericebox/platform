package auth

import (
	"context"
	"slices"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The role and the permissions of GET /auth/me, as the admin and catalog sites still read them: derived from the rights
// the person holds on everything. They decide nothing on the server and go away with the screens that read them.

// permissionRights names the rights that stand for a permission of the old model; one of them is enough.
var permissionRights = []struct {
	permission rbac.Permission
	rights     []rights.Right
}{
	{rbac.PermUsersRead, []rights.Right{rights.UsersView}},
	{rbac.PermUsersRoleWrite, []rights.Right{rights.RolesGrant}},
	{rbac.PermUsersStatusWrite, []rights.Right{rights.UsersStatus}},
	{rbac.PermUsersDelete, []rights.Right{rights.UsersDelete}},
	{rbac.PermUsersInvite, []rights.Right{rights.UsersInvite}},
	{rbac.PermPlatformSettingsRead, []rights.Right{rights.SettingsView}},
	{rbac.PermPlatformSettingsWrite, []rights.Right{rights.SettingsEdit}},
	{rbac.PermPlatformAuditRead, []rights.Right{rights.AuditView}},
	{rbac.PermPlatformErrorsRead, []rights.Right{rights.ErrorsView}},
	{rbac.PermPlatformErrorsWrite, []rights.Right{rights.ErrorsManage}},
	{rbac.PermNotificationsTemplatesRead, []rights.Right{rights.TemplatesView}},
	{rbac.PermNotificationsTemplatesWrite, []rights.Right{rights.TemplatesEdit}},
	{rbac.PermNotificationsSettingsRead, []rights.Right{rights.TemplatesView}},
	{rbac.PermNotificationsSettingsWrite, []rights.Right{rights.TemplatesEdit}},
	{rbac.PermNotificationsTest, []rights.Right{rights.TemplatesEdit}},
	{rbac.PermNotificationsBroadcast, []rights.Right{rights.BroadcastSend}},
	{rbac.PermNotificationsBannersRead, []rights.Right{rights.BroadcastView}},
	{rbac.PermNotificationsBannersWrite, []rights.Right{rights.BroadcastSend}},
	{rbac.PermExercisesRead, []rights.Right{rights.ModuleList}},
	{rbac.PermExercisesWrite, []rights.Right{rights.ModuleEdit}},
	{rbac.PermExercisesPublish, []rights.Right{rights.ModulePublish}},
	{rbac.PermExercisesDelete, []rights.Right{rights.ModuleDelete}},
	{rbac.PermExercisesExport, []rights.Right{rights.ModuleExport}},
	{rbac.PermExercisesElevationsRead, []rights.Right{rights.ModuleElevationDecide}},
	{rbac.PermExercisesElevationsWrite, []rights.Right{rights.ModuleElevationDecide}},
	{rbac.PermEventsRead, []rights.Right{rights.EventSee}},
	{rbac.PermEventsWrite, []rights.Right{rights.EventCreate}},
	{rbac.PermEventsSolutionAttemptsRead, []rights.Right{rights.EventAnswersView}},
	{rbac.PermEventsSolutionAttemptsWrite, []rights.Right{rights.EventAttemptsDecide}},
	{rbac.PermInfrastructureRead, []rights.Right{rights.InfraView}},
	{rbac.PermInfrastructureWrite, []rights.Right{rights.InfraOperate}},
	{rbac.PermAnalyticsRead, []rights.Right{rights.AnalyticsView}},
	{rbac.PermAnalyticsUsersRead, []rights.Right{rights.AnalyticsPeople}},
}

// onlyLooks: somebody who holds nothing but such rights on the platform is shown as a viewer.
func onlyLooks(r rights.Right) bool {
	return strings.HasSuffix(string(r), ".view") || slices.Contains([]rights.Right{rights.EventSee, rights.EventOpen,
		rights.ModuleList, rights.ModuleOpenParticipant, rights.ModuleOpenFull, rights.ModuleUsage}, r)
}

// SelfAccess is the role and the permissions the sites show for the signed-in person.
func (u *AuthUseCase) SelfAccess(ctx context.Context, userID uuid.UUID) (rbac.Role, []rbac.Permission, error) {
	own := []rbac.Permission{rbac.PermSelf, rbac.PermNotificationsSelf, rbac.PermBannersView, rbac.PermEventContentRead, rbac.PermEventResultsRead}
	if u.accounts == nil {
		return rbac.RoleUser, own, nil
	}
	held, full, err := u.accounts.OnEverything(ctx, userID)
	if err != nil {
		return "", nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the rights of the account").Err()
	}
	if full {
		return rbac.RoleSuperAdmin, []rbac.Permission{rbac.PermAll}, nil
	}
	out := own
	for _, p := range permissionRights {
		if slices.ContainsFunc(p.rights, held.Has) {
			out = append(out, p.permission)
		}
	}
	role := rbac.RoleUser
	switch list := held.List(); {
	case slices.ContainsFunc(list, func(r rights.Right) bool { return !onlyLooks(r) }):
		// The rights of one event, given on everything, open the admin site as well.
		role = rbac.RoleAdmin
	case len(list) > 0:
		role = rbac.RoleAdminViewer
	}
	return role, out, nil
}
