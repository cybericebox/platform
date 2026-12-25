package event_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestEventTaskPointsLimit(t *testing.T) {
	for _, points := range []int32{999, 1000} {
		t.Run(fmt.Sprint(points), func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			uc := newUC(q)
			eventID, attachmentID, challengeID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			q.EXPECT().GetEventExerciseByID(gomock.Any(), gomock.Any()).Return(postgres.EventExercise{ID: attachmentID, EventID: eventID, Status: int16(eventExerciseModel.StatusActive)}, nil)
			q.EXPECT().GetEventChallengeByID(gomock.Any(), gomock.Any()).Return(postgres.EventChallenge{ID: challengeID, EventExerciseID: attachmentID, Points: 100}, nil)
			if points == 999 {
				q.EXPECT().UpdateEventChallenge(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.UpdateEventChallengeParams) (postgres.EventChallenge, error) {
					if arg.Points != 999 {
						t.Fatalf("persisted points=%d, want 999", arg.Points)
					}
					return postgres.EventChallenge{ID: challengeID, Points: arg.Points}, nil
				})
				q.EXPECT().AdvanceEventResultRevision(gomock.Any(), gomock.Any())
				q.EXPECT().CreateEventResultChange(gomock.Any(), gomock.Any())
			}
			view, err := uc.UpdateEventChallenge(context.Background(), eventID, attachmentID, challengeID, event.UpdateEventChallengeInput{Points: points})
			if points == 1000 {
				if !errors.Is(err, eventChallengeModel.ErrEventChallengePointsInvalid.Err()) {
					t.Fatalf("oversize points: %v", err)
				}
			} else if err != nil || view.Points != 999 {
				t.Fatalf("boundary points: view=%+v err=%v", view, err)
			}
		})
	}
}

func TestTaskScoringOverrideRejectsAMinimumOverHundredPercent(t *testing.T) {
	q := newFormGateMock(gomock.NewController(t))
	unit := &testUoW{}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: unit}})
	id, attachmentID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q.EXPECT().GetEventExerciseByID(gomock.Any(), gomock.Any()).Return(postgres.EventExercise{ID: attachmentID, EventID: id, Status: int16(eventExerciseModel.StatusActive)}, nil)
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(startedEvent(id, time.Date(2026, 10, 20, 12, 0, 0, 0, time.UTC)), nil)
	err := uc.BulkUpdateChallengeScoring(context.Background(), id, attachmentID, event.BulkUpdateChallengeScoringInput{
		ChallengeIDs: []uuid.UUID{uuid.Must(uuid.NewV7())},
		Override:     &eventModel.ScoringProfile{Mode: eventModel.ScoringPopularityCurve, MinPercent: 101, FloorAtPercent: 50},
	})
	if !errors.Is(err, eventModel.ErrEventScoringProfileInvalid.Err()) || unit.saved {
		t.Fatalf("an override out of bounds must not commit: err=%v saved=%t", err, unit.saved)
	}
}
