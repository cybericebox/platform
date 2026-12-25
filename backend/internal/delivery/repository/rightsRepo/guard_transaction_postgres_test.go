package rightsRepo_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// A role given inside a transaction counts inside it and is forgotten with it.
func TestARolledBackGrantIsNotRemembered(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	id := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(id, "tx@test.test", time.Now()))
	require.NoError(t, err)
	_, err = db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, id)
	require.NoError(t, err)

	ctx = guard.With(ctx, guard.New(rightsRepo.New(db.Queries), nil).Person(id, guard.ViaSite, nil))
	units := postgres.NewUnitOfWorker[postgres.Querier](postgres.NewUoWFactory(db.Pool))
	open, _, unit, err := units.UnitOfWork(ctx)
	require.NoError(t, err)
	tx, ok := postgres.TransactionFromContext(open)
	require.True(t, ok)
	_, err = tx.Exec(open, `INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, 'support', 'fixture')`, id)
	require.NoError(t, err)
	held, err := guard.Can(open, rights.UsersInvite, rights.All())
	require.NoError(t, err)
	require.True(t, held, "seen inside the transaction")
	require.NoError(t, unit.Restore())

	held, err = guard.Can(ctx, rights.UsersInvite, rights.All())
	require.NoError(t, err)
	require.False(t, held, "rolled back with it")
}
