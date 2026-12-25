package mailUseCase_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	mailUseCase "github.com/cybericebox/platform/backend/internal/useCase/mail"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// The sorted journal pages through rows with equal keys without repeating or losing one, in every column and direction.
func TestEventMailJournalSortedPagesRowsWithEqualKeys(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	var eventID uuid.UUID
	ownerID := uuid.Must(uuid.NewV7())
	users := userRepo.New(db.Queries)
	owner, err := users.Create(ctx, userModel.NewIncompleteUser(ownerID, "owner@sorting.test", time.Now()))
	require.NoError(t, err)
	ownerID = owner.ID
	event, err := eventModel.NewEvent("sorting", "Sorting", time.Now(), time.Time{}, ownerID, time.Now())
	require.NoError(t, err)
	created, err := eventRepo.New(db.Queries).Create(ctx, event)
	require.NoError(t, err)
	eventID = created.ID
	at := time.Now().UTC().Truncate(time.Second)
	var all []uuid.UUID
	for i := range 9 {
		id := uuid.Must(uuid.NewV7())
		all = append(all, id)
		// Three groups of three rows that are equal in every sorted column.
		group := i % 3
		exec(`INSERT INTO notification_dispatches (id, notification_type, recipient_user_id, status, created_at, scope_event_id)
			VALUES ($1, $2, $3, 'done', $4, $5)`, id, []string{"a.one", "b.two", "c.three"}[group], uuid.Must(uuid.NewV7()), at, eventID)
		exec(`INSERT INTO notification_dispatch_targets (dispatch_id, channel, status, attempts, updated_at, transport)
			VALUES ($1, 'email', $2, $3, $4, $5)`, id, []string{"done", "error", "deferred"}[group], group, at.Add(time.Duration(group)*time.Minute), []string{"event", "platform", "env"}[group])
	}
	uc := mailUseCase.NewMailUseCase(mailUseCase.Dependencies{Repo: db.Queries})

	page := func(by string, desc bool, size int) []uuid.UUID {
		t.Helper()
		var out []uuid.UUID
		cursor := ""
		for range 20 {
			rows, total, next, err := uc.ListEventMailJournalSorted(ctx, eventID, dispatchModel.ListDispatchesFilter{Limit: int32(size + 1)},
				dispatchModel.EventSort{By: by, Desc: desc, Channel: "email", WithAddress: true, Cursor: cursor})
			require.NoError(t, err)
			require.EqualValues(t, len(all), total)
			for _, row := range rows {
				out = append(out, row.ID)
			}
			if next == "" {
				return out
			}
			cursor = next
		}
		t.Fatal("the pages never end")
		return nil
	}
	for _, by := range []string{"time", "recipient", "type", "status", "attempts", "transport"} {
		for _, desc := range []bool{false, true} {
			whole := page(by, desc, 100)
			require.ElementsMatch(t, all, whole, by)
			require.Equal(t, whole, page(by, desc, 2), "%s desc=%v: paged as the whole list", by, desc)
		}
	}
	// The order is the asked one: attempts 0, 1, 2 ascending are the groups a, b, c.
	ascending := page("attempts", false, 4)
	require.ElementsMatch(t, []uuid.UUID{all[0], all[3], all[6]}, ascending[:3])

	_, _, _, err = uc.ListEventMailJournalSorted(ctx, eventID, dispatchModel.ListDispatchesFilter{Limit: 3},
		dispatchModel.EventSort{By: "type", Channel: "email", Cursor: pagination.SortCursor{By: "time", ID: all[0]}.Encode()})
	require.ErrorIs(t, err, pagination.ErrInvalidCursor)
}
