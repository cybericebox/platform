package auth_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/pkg/token"
)

// The configured address is given full access only while nobody holds it: once somebody else does, neither the start of
// the platform nor the operator's link nor the break-glass gives it back.
func TestTheDesignatedAddressGetsNothingOnceSomebodyElseHoldsFullAccess(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	testhelpers.GrantAccountRoles(t, db)
	ctx := context.Background()
	users := userRepo.New(db.Queries)
	person := func(email string) uuid.UUID {
		u, err := users.Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, time.Now()))
		require.NoError(t, err)
		_, err = db.Pool.Exec(ctx, `UPDATE users SET status = 'active', email_confirmed = true WHERE id = $1`, u.ID)
		require.NoError(t, err)
		return u.ID
	}
	holder, designated := person("holder@example.test"), person("root@example.test")
	_, err := db.Pool.Exec(ctx, `UPDATE users SET role = 'super_admin' WHERE id = $1`, holder)
	require.NoError(t, err)
	store := rightsRepo.New(db.Queries)
	uc := auth.NewAuthUseCase(auth.Dependencies{
		Repo:     db.Queries,
		Accounts: rights.NewAccounts(rights.NewChecker(store, rights.FactorsOff, nil), store),
		Token:    token.MustNew(token.Config{TokenSignature: "test-signing-key-that-is-long-enough"}),
		Sessions: testSessions(t),
		Config:   config.AuthConfig{SuperAdminEmail: "root@example.test", Hosts: testHosts("example.test")},
	})

	require.NoError(t, uc.PromoteSuperAdminIfDesignated(ctx))
	full, err := rights.NewAccounts(rights.NewChecker(store, rights.FactorsOff, nil), store).HoldsFullAccess(ctx, designated)
	require.NoError(t, err)
	require.False(t, full)
	_, err = uc.IssueSuperAdminSetupLink(ctx)
	require.ErrorIs(t, err, auth.ErrAdminLinkNotHolder)
	require.ErrorIs(t, uc.ResetSuperAdminSecondFactor(ctx), auth.ErrBreakGlassNotSuperAdmin)
}
