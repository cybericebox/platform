package event_test

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgtype"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A part begins by its schedule without any solve: the revision of the results does not move, and the rating must not keep the
// set of parts it was read with.
func TestRatingFollowsThePartsThatCountAtTheMoment(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	clock := newFakeClock(uc)
	eventID, team := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	one, two := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	start := time.Date(2026, 9, 29, 12, 0, 0, 0, time.UTC) // the clock of the cache at the start of the test
	stage := func(id uuid.UUID, name string, opens time.Time) postgres.EventStage {
		return postgres.EventStage{ID: id, EventID: eventID, Name: name, OpensAt: opens, ClosesAt: pgtype.Timestamptz{Time: opens.Add(time.Hour), Valid: true}, RatingWeight: 1, KeepReadable: true, CreatedAt: start, UpdatedAt: start}
	}
	now := time.Now().UTC()
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(publicConfig(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 9, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().ListEventScoreboard(gomock.Any(), gomock.Any()).Return([]postgres.ListEventScoreboardRow{{TeamID: team, TeamName: "Blue", Points: 100, Solved: 1}}, nil).AnyTimes()
	q.EXPECT().ListEventScoreTimeline(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventStages(gomock.Any(), gomock.Any()).Return([]postgres.EventStage{
		stage(one, "Qualifying", start.Add(-time.Minute)), stage(two, "Final", start.Add(500*time.Millisecond)),
	}, nil).AnyTimes()
	q.EXPECT().GetEventContentStatistics(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentStatisticsRow{}, nil).AnyTimes()
	reads := 0
	q.EXPECT().ListEventRatingCells(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.ListEventRatingCellsParams) ([]postgres.ListEventRatingCellsRow, error) {
		reads++
		rows := []postgres.ListEventRatingCellsRow{{TeamID: team, StageID: one, Weight: 1, Points: 100, PartRating: 100, PartPlace: 1, OverallRating: 100, OverallPlace: 1}}
		if time.Unix(0, clock.nanos.Load()).After(start.Add(500 * time.Millisecond)) { // what the database says: the second part has begun
			rows = append(rows, postgres.ListEventRatingCellsRow{TeamID: team, StageID: two, Weight: 1, Points: 50, PartRating: 100, PartPlace: 1, OverallRating: 100, OverallPlace: 1})
		}
		return rows, nil
	}).AnyTimes()

	layout := eventContentModel.DefaultLiveLayout()
	layout.Widgets = []eventContentModel.LiveWidget{{ID: "table", Type: "table", X: 1, Y: 1, W: 12, H: 6, Props: map[string]json.RawMessage{"rating": json.RawMessage("true")}}}
	access := resultsViaBlockOf(q, eventID, event.ResultsAccess{}, layout)
	first, err := uc.GetResultsSnapshot(context.Background(), eventID, access, false)
	if err != nil || first.Rating == nil || len(first.Rating.Scopes) != 1 {
		t.Fatalf("one part counts: %+v, %v", first.Rating, err)
	}
	clock.advance(200 * time.Millisecond) // the second part opens at +0.5 s: still the same set, still the same read
	again, err := uc.GetResultsSnapshot(context.Background(), eventID, access, false)
	if err != nil || len(again.Rating.Scopes) != 1 || reads != 1 {
		t.Fatalf("the same set shares the read: scopes=%d reads=%d %v", len(again.Rating.Scopes), reads, err)
	}
	clock.advance(800 * time.Millisecond) // +1 s, inside the lifetime of the cache: the part has begun and the revision is the same (9)
	next, err := uc.GetResultsSnapshot(context.Background(), eventID, access, false)
	if err != nil || next.Revision != 9 {
		t.Fatalf("the revision did not move: %+v %v", next.Revision, err)
	}
	if len(next.Rating.Scopes) != 2 || reads != 2 {
		t.Fatalf("a part that began without a solve changes the rating: scopes=%d reads=%d", len(next.Rating.Scopes), reads)
	}
}

// The stream of a reader of the rating asks for a new snapshot when a part begins, though no revision moved.
func TestLiveRatingStreamReloadsWhenAPartBegins(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	clock := newFakeClock(uc)
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	one, two := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	start := time.Date(2026, 9, 29, 12, 0, 0, 0, time.UTC)
	stage := func(id uuid.UUID, opens time.Time) postgres.EventStage {
		return postgres.EventStage{ID: id, EventID: eventID, Name: "Part", OpensAt: opens, ClosesAt: pgtype.Timestamptz{Time: opens.Add(time.Hour), Valid: true}, RatingWeight: 1, KeepReadable: true, CreatedAt: start, UpdatedAt: start}
	}
	now := time.Now().UTC()
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(publicConfig(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 6, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().ListEventResultChangesAfter(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventStages(gomock.Any(), gomock.Any()).Return([]postgres.EventStage{stage(one, start.Add(-time.Minute)), stage(two, start.Add(500*time.Millisecond))}, nil).AnyTimes()

	layout := eventContentModel.DefaultLiveLayout()
	layout.Widgets = []eventContentModel.LiveWidget{{ID: "table", Type: "table", X: 1, Y: 1, W: 12, H: 6, Props: map[string]json.RawMessage{"rating": json.RawMessage("true")}}}
	stream := uc.OpenLiveResults(eventID, resultsViaBlockOf(q, eventID, event.ResultsAccess{UserID: &userID}, layout), false)
	ctx := context.Background()
	if replay, err := stream.Replay(ctx, 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("the first tick: %+v, %v", replay, err)
	}
	clock.advance(200 * time.Millisecond)
	if replay, err := stream.Replay(ctx, 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("the same set of parts: %+v, %v", replay, err)
	}
	clock.advance(800 * time.Millisecond)
	if replay, err := stream.Replay(ctx, 6); err != nil || !replay.SnapshotRequired {
		t.Fatalf("a part began: the client loads the snapshot again: %+v, %v", replay, err)
	}
	if replay, err := stream.Replay(ctx, 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("and then it is quiet again: %+v, %v", replay, err)
	}
}
