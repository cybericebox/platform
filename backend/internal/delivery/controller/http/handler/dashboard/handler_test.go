package dashboard

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/dashboardRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/adminDashboard"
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
	// A holder of everything sees the solves series; one who sees events and people only gets it empty.
	for role, solves := range map[string]int{"everything": 7, "people": 0} {
		grant := rights.Grant{Full: true}
		if role == "people" {
			grant = rights.Grant{Rights: []rights.Right{rights.EventSee, rights.UsersView}}
		}
		ctx := rights.WithChecker(rbac.ContextWithCurrentUserSession(
			context.Background(),
			rbac.Claims{UserID: uuid.Must(uuid.NewV7())},
		), rights.NewChecker(holding(grant), rights.FactorsOff, nil))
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

type holding rights.Grant

func (h holding) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{rights.Grant(h)}}, nil
}
