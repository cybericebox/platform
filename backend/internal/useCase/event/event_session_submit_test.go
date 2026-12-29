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
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An event-only session stays open after the finish (authModel.EventSessionAfterFinish), but it cannot answer: the
// event itself refuses the submission.
func TestSubmitChallenge_EventSessionAfterFinish(t *testing.T) {
	q := newFormGateMock(gomock.NewController(t))
	unit := &testUoW{}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: unit}})
	eventID, userID, teamID, challengeID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	finished := startedEvent(eventID, now)
	finished.FinishAt = pgtype.Timestamptz{Time: now.Add(-time.Minute), Valid: true}
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, TeamID: uuid.NullUUID{UUID: teamID, Valid: true}, CreatedAt: now}, nil).AnyTimes()
	q.EXPECT().ReserveRequestIdempotency(gomock.Any(), gomock.Any()).Return([]postgres.RequestIdempotency{{}}, nil)
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(finished, nil).AnyTimes()
	q.EXPECT().GetTeamTaskAccessFacts(gomock.Any(), gomock.Any()).Return(postgres.GetTeamTaskAccessFactsRow{ShownBeforeOpen: true, KeptAfterClose: true, EventID: eventID, Readiness: 2, Published: true, StagePhase: 1, PrerequisitesSolved: true, AfterDone: true}, nil)
	q.EXPECT().CreateEventActivity(gomock.Any(), gomock.Any()).Return(nil)

	ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: userID, Role: rbac.RoleUser, EventID: eventID})
	_, err := uc.SubmitChallenge(ctx, eventID, userID, challengeID, event.SubmitChallengeInput{Answer: "ICE{late}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: now})
	if !errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()) || unit.saved {
		t.Fatalf("err=%v saved=%v", err, unit.saved)
	}
}
