package dashboard

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/dashboardRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/platformAnalyticsRepo"
	"github.com/cybericebox/backend/internal/model/rbac"
	"github.com/cybericebox/backend/internal/testhelpers"
	"github.com/cybericebox/backend/internal/useCase/adminDashboard"
)

type noMail struct{}

func (noMail) PlatformMailConfigured(context.Context) (bool, error) { return false, nil }

// On a platform with nothing on it yet every list of the answer is a list, whatever the role: the admin role has no
// analytics, so it gets no solves series, which is empty and not null.
func TestTheDashboardOfAnEmptyPlatformHasNoNullLists(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	board := adminDashboard.New(
		dashboardRepo.New(db.Queries),
		platformAnalyticsRepo.New(db.Queries),
		noMail{},
	)
	for role, solves := range map[rbac.Role]int{rbac.RoleSuperAdmin: 7, rbac.RoleAdmin: 0, rbac.RoleAdminViewer: 0} {
		ctx := rbac.ContextWithCurrentUserSession(
			context.Background(),
			rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: role},
		)
		view, err := board.GetAdminDashboard(ctx)
		require.NoError(t, err, role)
		raw, err := json.Marshal(toResponse(view))
		require.NoError(t, err)
		var answer struct {
			Attention          []any
			CurrentAndUpcoming []any
			Trends7d           map[string][]any
		}
		require.NoError(t, json.Unmarshal(raw, &answer))
		require.NotNil(t, answer.Attention, role)
		require.NotNil(t, answer.CurrentAndUpcoming, role)
		for _, name := range []string{"Days", "Registrations", "ActiveUsers", "Solves"} {
			require.NotNil(t, answer.Trends7d[name], "%s: %s", role, name)
		}
		require.Len(t, answer.Trends7d["Days"], 7, role)
		require.Len(t, answer.Trends7d["Registrations"], 7, role)
		require.Len(t, answer.Trends7d["Solves"], solves, role)
	}
}
