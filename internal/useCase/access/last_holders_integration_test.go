package access_test

import (
	"context"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/useCase/access"
)

// Full access always has a holder: when the two last holders give it up, or take it from each other, at the same moment,
// one of the two changes is refused.
func TestTheTwoLastHoldersOfFullAccessCannotBothGo(t *testing.T) {
	f := setup(t)
	holders := func() (ids []uuid.UUID, grants []uuid.UUID) {
		rows, err := f.db.Pool.Query(context.Background(), `SELECT subject_id, id FROM access_grants WHERE role_key = 'super_admin' ORDER BY subject_id`)
		require.NoError(t, err)
		defer rows.Close()
		for rows.Next() {
			var person, grant uuid.UUID
			require.NoError(t, rows.Scan(&person, &grant))
			ids, grants = append(ids, person), append(grants, grant)
		}
		require.NoError(t, rows.Err())
		return ids, grants
	}
	together := func(a, b func() error) (failed int) {
		var wg sync.WaitGroup
		start := make(chan struct{})
		errs := make(chan error, 2)
		for _, change := range []func() error{a, b} {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				errs <- change()
			}()
		}
		close(start)
		wg.Wait()
		close(errs)
		for err := range errs {
			if err != nil {
				failed++
			}
		}
		return failed
	}
	f.holder("first@test.test", rights.RoleFullAccess)
	f.holder("second@test.test", rights.RoleFullAccess)
	for round := range 20 {
		ids, grants := holders()
		require.Len(t, ids, 2)
		var failed int
		if round%2 == 0 {
			failed = together(
				func() error { return f.uc.LeaveAccessGrant(as(ids[0]), grants[0]) },
				func() error { return f.uc.LeaveAccessGrant(as(ids[1]), grants[1]) })
		} else {
			failed = together(
				func() error { return f.uc.RevokeAccessGrant(as(ids[0]), access.Object{}, grants[1]) },
				func() error { return f.uc.RevokeAccessGrant(as(ids[1]), access.Object{}, grants[0]) })
		}
		require.Equalf(t, 1, failed, "round %d", round)
		left, _ := holders()
		require.Lenf(t, left, 1, "round %d", round)
		gone := ids[0]
		if left[0] == ids[0] {
			gone = ids[1]
		}
		f.exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin')`, gone)
	}
}
