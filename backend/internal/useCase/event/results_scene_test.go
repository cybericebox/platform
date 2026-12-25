package event_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The hall screen may run live (LiveFreeze off) while the participant's block
// of a page shows the frozen board: each read follows its own rule, and the
// scene the cut was made for says which state the reader is in.
func TestHallRunsLiveWhileTheParticipantsBlockIsFrozen(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, userID, team := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	started := startedEvent(eventID, now)
	frozenAt := started.FinishAt.Time.Add(-90 * time.Minute)
	cfg := frozenConfig(eventID, now, 10)
	cfg.ResultsLiveFreeze = false
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(cfg, nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(started, nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 3, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, CreatedAt: now}, nil).AnyTimes()
	q.EXPECT().ListEventScoreboard(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.ListEventScoreboardParams) ([]postgres.ListEventScoreboardRow, error) {
		points := int64(500) // live
		if p.Cutoff.Valid {
			points = 100 // frozen
		}
		return []postgres.ListEventScoreboardRow{{TeamID: team, TeamName: "Blue", Points: points, Solved: 1}}, nil
	}).AnyTimes()
	q.EXPECT().ListEventScoreTimeline(gomock.Any(), gomock.Any()).Return([]postgres.ListEventScoreTimelineRow{{EventTeamID: team, Points: 100, SolvedAt: frozenAt.Add(-time.Hour)}}, nil).AnyTimes()
	q.EXPECT().ListEventStages(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()

	q.EXPECT().GetEventContentStatistics(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentStatisticsRow{PublishedChallengeCount: 4, PublishedMaxPoints: 400}, nil).AnyTimes()

	hall, err := uc.GetResultsSnapshot(context.Background(), eventID, resultsViaScreenLink(q, eventID), true)
	if err != nil || hall.Freeze.Applied || len(hall.Scoreboard) != 1 || hall.Scoreboard[0].Points != 500 || hall.Scene != eventContentModel.LiveSceneRunning {
		t.Fatalf("the hall runs live: %+v, %v", hall, err)
	}
	block, err := uc.GetResultsSnapshot(context.Background(), eventID, resultsViaBlock(q, eventID, event.ResultsAccess{UserID: &userID, Role: rbac.RoleUser}), false)
	if err != nil || !block.Freeze.Applied || len(block.Scoreboard) != 1 || block.Scoreboard[0].Points != 100 || block.Scene != eventContentModel.LiveSceneFrozen {
		t.Fatalf("the participant's block is frozen, whatever the hall shows: %+v, %v", block, err)
	}
}

// When the event passes into another state by the clock, the open stream asks
// for a snapshot at once: the screen of the new state reads other data.
func TestStreamAsksForASnapshotWhenTheEventStateChanges(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	row := startedEvent(eventID, now)
	row.StartAt = now.Add(1200 * time.Millisecond)
	row.AvailableFrom = now.Add(-time.Hour)
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(publicConfig(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(row, nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 6, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().ListEventResultChangesAfter(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()

	stream := uc.OpenLiveResults(eventID, resultsViaBlock(q, eventID, event.ResultsAccess{UserID: &userID}), false)
	if replay, err := stream.Replay(context.Background(), 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("before the start: %+v, %v", replay, err)
	}
	time.Sleep(1300 * time.Millisecond)
	if replay, err := stream.Replay(context.Background(), 6); err != nil || !replay.SnapshotRequired {
		t.Fatalf("the start must ask for a snapshot at once: %+v, %v", replay, err)
	}
	if replay, err := stream.Replay(context.Background(), 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("and only once: %+v, %v", replay, err)
	}
}

// A revoked link closes the open stream at its next tick, with no wait for the viewer refresh.
func TestRevokedScreenLinkClosesTheOpenStream(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, screenID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	token := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32))
	hash := eventContentModel.HashLiveScreenToken(token)
	link := postgres.EventLiveScreenLink{ID: uuid.Must(uuid.NewV7()), EventID: eventID, ScreenID: screenID, TokenHash: hash, CreatedAt: now}
	q.EXPECT().GetEventLiveScreenLinkByTokenHash(gomock.Any(), hash).Return(link, nil).AnyTimes()
	gomock.InOrder(
		q.EXPECT().ListActiveLiveScreenTokenHashes(gomock.Any(), gomock.Any()).Return([]postgres.ListActiveLiveScreenTokenHashesRow{{TokenHash: hash}}, nil),
		q.EXPECT().ListActiveLiveScreenTokenHashes(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes(),
	)
	layout, _ := json.Marshal(eventContentModel.DefaultLiveLayout())
	q.EXPECT().GetEventLiveScreen(gomock.Any(), gomock.Any()).Return(postgres.EventLiveScreen{ID: screenID, EventID: eventID, Layout: layout}, nil).AnyTimes()
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(publicConfig(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 6, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().ListEventResultChangesAfter(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()

	access := event.LiveScreenResultsAccess
	access.ScreenToken = token
	stream := uc.OpenLiveResults(eventID, access, true)
	if replay, err := stream.Replay(context.Background(), 6); err != nil || replay.SnapshotRequired {
		t.Fatalf("a working link: %+v, %v", replay, err)
	}
	event.InvalidateLiveScreenTokens(uc) // what revoking the link does
	if _, err := stream.Replay(context.Background(), 6); !errors.Is(err, eventContentModel.ErrLiveScreenTokenInvalid.Err()) {
		t.Fatalf("a revoked link must close the stream at the next tick: %v", err)
	}
}
