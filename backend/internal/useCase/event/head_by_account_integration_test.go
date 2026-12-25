package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The head of a new event chosen from the search is appointed by the address of that account.
func TestCreateEventNamesTheHeadByAccount(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	var appointed string
	f.uc.SetHeadAppointer(func(_ context.Context, _ event.IRepository, _, _ uuid.UUID, email string) (event.AfterCommit, error) {
		appointed = email
		return nil, nil
	})
	var owner string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, f.ownerID).Scan(&owner))
	input := func(tag string, head uuid.UUID) event.CreateEventInput {
		return event.CreateEventInput{Tag: tag, Name: tag, AvailableFrom: time.Now().Add(time.Hour), CreatedBy: f.ownerID, HeadUserID: head}
	}

	_, err := f.uc.CreateEvent(ctx, input("byaccount", f.ownerID))
	require.NoError(t, err)
	require.Equal(t, owner, appointed)
	_, err = f.uc.CreateEvent(ctx, input("nobody", uuid.Must(uuid.NewV7())))
	require.ErrorIs(t, err, userModel.ErrUserNotFound.Err())
}
