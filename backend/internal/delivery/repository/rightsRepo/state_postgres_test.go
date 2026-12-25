package rightsRepo_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The state moves with every change that moves what a person holds, so a loaded caller knows when to read again.
func TestTheStateMovesWithTheRoles(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	id := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(id, "state@test.test", time.Now()))
	require.NoError(t, err)
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, id)

	store := rightsRepo.New(db.Queries)
	read := func() guard.State {
		t.Helper()
		state, err := store.State(ctx, id)
		require.NoError(t, err)
		return state
	}
	seen := read()
	require.True(t, seen.Admitted && seen.Active)
	moved := func(what string) {
		t.Helper()
		now := read()
		require.NotEqual(t, seen, now, what)
		seen = now
	}

	testhelpers.GiveRole(t, db, id, "support")
	moved("a role given")
	exec(`INSERT INTO access_role_rights (role_key, right_key) VALUES ('support', 'audit.view')`)
	moved("a right added to a held role")
	exec(`DELETE FROM access_role_rights WHERE role_key = 'support' AND right_key = 'audit.view'`)
	moved("a right taken out of a held role")
	group := uuid.Must(uuid.NewV7())
	exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'g')`, group)
	exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, id)
	moved("joining a group")
	exec(`DELETE FROM access_grants WHERE subject_id = $1`, id)
	moved("a role taken")
	exec(`UPDATE users SET status = 'blocked' WHERE id = $1`, id)
	moved("the account blocked")
	require.False(t, seen.Admitted || seen.Active)
	exec(`UPDATE users SET status = 'incomplete' WHERE id = $1`, id)
	moved("the block lifted before the set-up was finished")
	require.True(t, seen.Admitted)
	require.False(t, seen.Active)
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, id)
	moved("the set-up finished")
	exec(`UPDATE users SET deleted_at = now() WHERE id = $1`, id)
	moved("the account removed")
	require.False(t, seen.Admitted || seen.Active)

	gone, err := store.State(ctx, uuid.Must(uuid.NewV7()))
	require.NoError(t, err)
	require.Equal(t, guard.State{}, gone)
}
