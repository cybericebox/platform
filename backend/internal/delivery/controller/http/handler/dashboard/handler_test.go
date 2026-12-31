package dashboard

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/dashboardRepo"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/adminDashboard"
)

type noMail struct{}

func (noMail) PlatformMailConfigured(context.Context) (bool, error) { return false, nil }

// On a platform with nothing on it yet every list of the answer is a list.
func TestTheDashboardOfAnEmptyPlatformHasNoNullLists(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	board := adminDashboard.New(dashboardRepo.New(db.Queries), noMail{})
	ctx := rights.WithChecker(rbac.ContextWithCurrentUserSession(
		context.Background(),
		rbac.Claims{UserID: uuid.Must(uuid.NewV7())},
	), rights.NewChecker(holding(rights.Grant{Full: true}), rights.FactorsOff, nil))

	view, err := board.GetAdminDashboard(ctx)
	require.NoError(t, err)
	raw, err := json.Marshal(toResponse(view))
	require.NoError(t, err)
	var answer struct {
		Attention          []any
		CurrentAndUpcoming []any
	}
	require.NoError(t, json.Unmarshal(raw, &answer))
	require.NotNil(t, answer.Attention)
	require.NotNil(t, answer.CurrentAndUpcoming)
}

type holding rights.Grant

func (h holding) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{rights.Grant(h)}}, nil
}
