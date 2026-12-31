package exercise_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// requireOneOwner: the module has exactly one row of ownership, of the given person.
func requireOneOwner(t *testing.T, db *testhelpers.TestDB, module, owner uuid.UUID) {
	t.Helper()
	var owners []uuid.UUID
	require.NoError(t, db.Pool.QueryRow(context.Background(), `SELECT COALESCE(array_agg(subject_id), '{}') FROM module_access_grants WHERE exercise_id = $1 AND role_key = 'module_owner'`, module).Scan(&owners))
	require.Equal(t, []uuid.UUID{owner}, owners)
}
