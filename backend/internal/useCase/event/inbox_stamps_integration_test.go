package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/inboxRepo"
)

// The stamp the signal streams watch moves when an item comes, is read, or a personal banner is put up or dismissed, and
// only for the user it belongs to.
func TestInboxStampsMoveWithTheInbox(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	repo := inboxRepo.New(f.db.Queries)
	first, second := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	read := func() map[uuid.UUID]string {
		t.Helper()
		stamps, err := repo.Stamps(ctx, []uuid.UUID{first, second})
		require.NoError(t, err)
		require.Len(t, stamps, 2, "a user with nothing has a stamp too")
		return stamps
	}
	seen := read()
	moved := func(sql string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
		next := read()
		require.NotEqual(t, seen[first], next[first], sql)
		require.Equal(t, seen[second], next[second], sql)
		seen = next
	}
	item, banner := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	moved(`INSERT INTO in_app_notifications(id, user_id, surface) VALUES($1, $2, 'inbox')`, item, first)
	moved(`UPDATE in_app_notifications SET read_at = now() WHERE id = $1`, item)
	moved(`INSERT INTO in_app_notifications(id, user_id, surface) VALUES($1, $2, 'banner')`, banner, first)
	moved(`UPDATE in_app_notifications SET dismissed_at = now() WHERE id = $1`, banner)
}
