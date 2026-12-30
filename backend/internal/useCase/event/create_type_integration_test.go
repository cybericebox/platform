package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The type of an event is chosen when it is created: closed unless said otherwise; a copy keeps the source's unless
// one is chosen.
func TestCreateEventTakesTheType(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	admin := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@type.test", time.Now()))
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, admin)
	require.NoError(t, err)
	testhelpers.GiveRole(t, f.db, admin, "admin")
	mustOrganise(t, f, admin)
	mustUseEveryModule(t, f.db, admin)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_configs SET registration = 1 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)

	create := func(tag string, registration *eventConfigModel.Registration, from uuid.UUID) (int, error) {
		view, createErr := f.uc.CreateEvent(asPerson(f, ctx), event.CreateEventInput{Tag: tag, Name: tag, AvailableFrom: time.Now(), CreatedBy: admin,
			Registration: registration, CopyFromEventID: from})
		if createErr != nil {
			return 0, createErr
		}
		return f.count(t, `SELECT registration::int FROM event_configs WHERE event_id = $1`, view.ID), nil
	}
	open, wrong := eventConfigModel.RegistrationOpen, eventConfigModel.Registration(7)
	for _, tc := range []struct {
		tag          string
		registration *eventConfigModel.Registration
		from         uuid.UUID
		want         eventConfigModel.Registration
	}{
		{"plain", nil, uuid.Nil, eventConfigModel.RegistrationClose},
		{"public", &open, uuid.Nil, eventConfigModel.RegistrationOpen},
		{"copy", nil, f.eventID, eventConfigModel.RegistrationApproval},
		{"copyopen", &open, f.eventID, eventConfigModel.RegistrationOpen},
	} {
		got, err := create(tc.tag, tc.registration, tc.from)
		require.NoError(t, err, tc.tag)
		require.Equal(t, int(tc.want), got, tc.tag)
	}
	_, err = create("wrong", &wrong, uuid.Nil)
	require.ErrorIs(t, err, eventConfigModel.ErrRegistrationInvalid.Err())
}
