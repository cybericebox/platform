package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	event "github.com/cybericebox/backend/internal/useCase/event"
)

func TestUpdateEventScoringProfileRejectsPopularityForRollingJoin(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	now := time.Now()
	e := startedEvent(id, now)
	e.JoinPolicy = int16(eventModel.JoinPolicyRolling)
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(e, nil)
	_, err := uc.UpdateEventScoringProfile(context.Background(), id, event.UpdateEventScoringProfileInput{Profile: eventModel.ScoringProfile{Mode: eventModel.ScoringPopularityCurve, MinPercent: 10, FloorAtPercent: 50}}, uuid.Must(uuid.NewV7()))
	if err == nil {
		t.Fatal("popularity scoring must require a locked-at-start roster")
	}
}

func TestUpdateEventScoringProfileWritesFullProfile(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id, actor := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	e := startedEvent(id, now)
	e.UpdatedAt = pgtype.Timestamptz{Time: now, Valid: true}
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(e, nil)
	q.EXPECT().UpdateEventScoringProfile(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.UpdateEventScoringProfileParams) (int64, error) {
		if arg.ID != id || arg.ScoringMode != int16(eventModel.ScoringFirstSolvesLadder) || arg.DynamicAlgorithm != 1 || !arg.ForceEventScoring {
			t.Fatalf("unexpected scoring update: %+v", arg)
		}
		return 1, nil
	})
	v, err := uc.UpdateEventScoringProfile(context.Background(), id, event.UpdateEventScoringProfileInput{Profile: eventModel.ScoringProfile{Mode: eventModel.ScoringFirstSolvesLadder, MinPercent: 10, FloorAtPercent: 50}, ForceEventScoring: true}, actor)
	if err != nil {
		t.Fatalf("UpdateEventScoringProfile: %v", err)
	}
	if v.Profile.Mode != eventModel.ScoringFirstSolvesLadder || !v.ForceEventScoring {
		t.Fatalf("unexpected response: %+v", v)
	}
}

// Points of a solve are kept with it, so the table is fixed once the event has started; sending the saved one is fine.
func TestThePointsTableIsFixedAfterTheStart(t *testing.T) {
	for name, hard := range map[string]int32{"the saved table": eventModel.DefaultPointsTable().Hard, "another table": 600} {
		t.Run(name, func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			uc := newUC(q)
			id := uuid.Must(uuid.NewV7())
			e := startedEvent(id, time.Now())
			q.EXPECT().GetEventByID(gomock.Any(), id).Return(e, nil)
			table := eventModel.DefaultPointsTable()
			same := hard == table.Hard
			table.Hard = hard
			if same {
				q.EXPECT().UpdateEventScoringProfile(gomock.Any(), gomock.Any()).Return(int64(1), nil)
			}
			_, err := uc.UpdateEventScoringProfile(context.Background(), id, event.UpdateEventScoringProfileInput{
				Profile: eventModel.ScoringProfile{Mode: eventModel.ScoringStatic}, PointsByDifficulty: &table,
			}, uuid.Must(uuid.NewV7()))
			if same && err != nil || !same && !errors.Is(err, eventModel.ErrEventPointsTableLocked.Err()) {
				t.Fatalf("table after the start: %v", err)
			}
		})
	}
}

// The journal says what the points table was and what it is now.
func TestAChangeOfThePointsTableIsInTheJournal(t *testing.T) {
	q := newFormGateMockWithoutJournal(gomock.NewController(t))
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	e := notStartedEvent(id, time.Now())
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(e, nil).AnyTimes()
	q.EXPECT().UpdateEventScoringProfile(gomock.Any(), gomock.Any()).Return(int64(1), nil)
	q.EXPECT().AdvanceEventResultRevision(gomock.Any(), gomock.Any()).AnyTimes()
	q.EXPECT().CreateEventResultChange(gomock.Any(), gomock.Any()).AnyTimes()
	var entry postgres.CreateEventJournalEntryParams
	q.EXPECT().CreateEventJournalEntry(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.CreateEventJournalEntryParams) error {
		entry = arg
		return nil
	})
	table := eventModel.DefaultPointsTable()
	old := table.Hard
	table.Hard = old + 100
	if _, err := uc.UpdateEventScoringProfile(context.Background(), id, event.UpdateEventScoringProfileInput{
		Profile: eventModel.ScoringProfile{Mode: eventModel.ScoringStatic}, PointsByDifficulty: &table,
	}, uuid.Must(uuid.NewV7())); err != nil {
		t.Fatal(err)
	}
	var before, after map[string]any
	if json.Unmarshal(entry.Before, &before) != nil || json.Unmarshal(entry.After, &after) != nil {
		t.Fatalf("facts: %s %s", entry.Before, entry.After)
	}
	if before["points_hard"] != float64(old) || after["points_hard"] != float64(old+100) {
		t.Errorf("points_hard: %v -> %v", before["points_hard"], after["points_hard"])
	}
}
