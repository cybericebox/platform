package errorJournalRepo_test

import (
	"context"
	"math"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

// Only an active, confirmed account that may view errors (by that right, by managing them or by full access) is
// offered as a recipient, and only those are told to have the right.
func TestRecipientCandidatesAndRightToSeeErrors(t *testing.T) {
	r, db := newRepo(t)
	ctx := context.Background()
	add := func(email, status string, confirmed bool, role string) {
		id := uuid.Must(uuid.NewV7())
		_, err := db.Pool.Exec(ctx, `INSERT INTO users (id, email, first_name, last_name, role, status, email_confirmed) VALUES ($1, $2, 'Test', $2, 'user', $3, $4)`, id, email, status, confirmed)
		require.NoError(t, err)
		if role != "" {
			_, err = db.Pool.Exec(ctx, `INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, $2, 'fixture')`, id, role)
			require.NoError(t, err)
		}
	}
	add("full@example.test", "active", true, "super_admin")
	add("manage@example.test", "active", true, "sysadmin")
	add("view@example.test", "active", true, "admin_viewer")
	add("none@example.test", "active", true, "support")
	add("plain@example.test", "active", true, "")
	add("blocked@example.test", "blocked", true, "sysadmin")
	add("unconfirmed@example.test", "active", false, "sysadmin")

	people, total, err := r.RecipientCandidates(ctx, "example.test", 2, 0)
	require.NoError(t, err)
	require.Equal(t, int64(3), total)
	require.Len(t, people, 2)
	rest, _, err := r.RecipientCandidates(ctx, "example.test", 2, 2)
	require.NoError(t, err)
	var emails []string
	for _, person := range append(people, rest...) {
		emails = append(emails, person.Email)
	}
	require.ElementsMatch(t, []string{"full@example.test", "manage@example.test", "view@example.test"}, emails)

	beyond, total, err := r.RecipientCandidates(ctx, "example.test", 2, math.MaxInt32+1)
	require.NoError(t, err)
	require.Equal(t, int64(3), total)
	require.Empty(t, beyond, "a page past the end, not a wrapped offset")

	users, err := r.RecipientUsers(ctx, []string{"full@example.test", "manage@example.test", "view@example.test", "none@example.test", "plain@example.test"})
	require.NoError(t, err)
	sees := map[string]bool{}
	for _, u := range users {
		sees[u.Email] = u.SeesErrors
	}
	require.Equal(t, map[string]bool{"full@example.test": true, "manage@example.test": true, "view@example.test": true, "none@example.test": false, "plain@example.test": false}, sees)
}
