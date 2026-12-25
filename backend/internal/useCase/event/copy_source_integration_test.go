package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Seeing a source event is not enough to take its own modules: they go with their flags, so they need the right to
// copy them.
func TestCopyingAnEventTakesItsOwnModulesOnlyWithTheRightToCopyThem(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	now := time.Now()
	value, err := exerciseModel.NewEventExercise("Own module", "", nil, f.eventID, uuid.Nil, now)
	own := publishShownModule(t, f, value, err)
	_, err = f.uc.AttachExercise(ctx, f.eventID, event.AttachExerciseInput{ExerciseVersionID: own.version, VariantMode: eventExerciseModel.VariantModePerTeam}, f.ownerID)
	require.NoError(t, err)

	viewer := uuid.Must(uuid.NewV7())
	_, err = userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(viewer, "viewer@copy.test", now))
	require.NoError(t, err)
	mustUseEveryModule(t, f.db, viewer)
	testhelpers.GiveRole(t, f.db, viewer, createOnlyRole(t, f))
	testhelpers.GiveRole(t, f.db, viewer, "admin_viewer")
	// An observer at the event sees what a copy carries, and holds no right to copy its modules.
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_observer')`, f.eventID, viewer)
	require.NoError(t, err)
	infra := true
	_, err = f.uc.CreateEvent(asPerson(f, ctx), event.CreateEventInput{Tag: "viewed", Name: "Viewed", AvailableFrom: now, CreatedBy: viewer,
		InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotAvailable.Err())
	var refusal interface{ PublicContext() map[string]any }
	require.ErrorAs(t, err, &refusal)
	require.Equal(t, []string{"Own module"}, refusal.PublicContext()[eventExerciseModel.ContextModules])
}
