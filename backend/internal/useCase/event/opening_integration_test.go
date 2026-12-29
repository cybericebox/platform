package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// Before its date a site is closed to everybody. Whoever will be let in is told when it opens; everybody else gets
// the answer of an address that has no event.
func TestEventOpeningIsToldOnlyToThePeopleOfTheEvent(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	moderator, manager := f.withRole(t, "event_moderator"), f.withRole(t, "event_manager")
	stranger := f.withRole(t, "event_observer")
	outsider, ok := rbac.CurrentUserSessionFromContext(stranger)
	require.True(t, ok)
	_, err := f.db.Pool.Exec(ctx, `DELETE FROM event_access_grants WHERE subject_id = $1`, outsider.UserID)
	require.NoError(t, err)
	now := time.Now()
	opens := now.Add(48 * time.Hour).Truncate(time.Second)
	notFound := eventModel.ErrEventNotFound.Err()
	tell := func(as context.Context, tag string) (bool, error) {
		claims, _ := rbac.CurrentUserSessionFromContext(as)
		view, err := f.uc.GetEventOpening(as, tag, claims.UserID, now)
		if err != nil {
			return false, err
		}
		require.Equal(t, f.eventID, view.EventID)
		require.True(t, view.AvailableFrom.Equal(opens))
		return view.CanChangeDate, nil
	}

	// an open site says nothing here: it answers for itself
	_, err = tell(manager, "stands")
	require.ErrorIs(t, err, notFound)

	_, err = f.db.Pool.Exec(ctx, `UPDATE events SET available_from = $2 WHERE id = $1`, f.eventID, opens)
	require.NoError(t, err)

	change, err := tell(manager, "stands")
	require.NoError(t, err)
	require.True(t, change, "the manager edits the basics of the event")
	change, err = tell(moderator, "stands")
	require.NoError(t, err)
	require.False(t, change, "a moderator does not move the date")

	_, strangerErr := tell(stranger, "stands")
	_, unknownErr := tell(manager, "nothing")
	require.ErrorIs(t, strangerErr, notFound)
	require.ErrorIs(t, unknownErr, notFound)
	require.Equal(t, unknownErr.Error(), strangerErr.Error(), "no difference between a closed event and none")
	_, err = f.uc.GetEventOpening(ctx, "stands", uuid.Nil, now)
	require.ErrorIs(t, err, notFound)
}
