package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Who has a module only through "all events" cannot attach a later publication by naming its id: only the accepted
// version is theirs.
func TestAttachExercise_RefusesAVersionThatWasNotAccepted(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: &testUoW{}}})
	eventID, exerciseID, accepted, later := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), later).Return(postgres.ExerciseVersion{
		ID: later, ExerciseID: exerciseID, Status: string(exerciseModel.VersionStatusPublished), PublishedAt: pgtype.Timestamptz{Time: now, Valid: true},
		Variants: []byte(`[{"tasks":[{"name":"Task","difficulty":"easy"}]}]`), CreatedAt: now,
	}, nil)
	q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(postgres.Exercise{ID: exerciseID}, nil)
	q.EXPECT().GetModuleVersionForEvent(gomock.Any(), gomock.Any()).Return(postgres.GetModuleVersionForEventRow{VersionID: accepted}, nil)
	q.EXPECT().EventPinsExerciseVersion(gomock.Any(), gomock.Any()).Return(false, nil)

	_, err := uc.AttachExercise(context.Background(), eventID, event.AttachExerciseInput{ExerciseVersionID: later, VariantMode: eventExerciseModel.VariantModePerTeam}, uuid.Must(uuid.NewV7()))
	if !errors.Is(err, eventExerciseModel.ErrEventExerciseNotAvailable.Err()) {
		t.Fatalf("want ErrEventExerciseNotAvailable, got %v", err)
	}
}
