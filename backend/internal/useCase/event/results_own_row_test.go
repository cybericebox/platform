package event_test

import (
	"context"
	"encoding/json"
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

// A table of a results block lists its first places; the participant's own
// team stands after them even below the last place, and only the participant
// is told that row.
func TestBlockTableAddsTheOwnTeamBelowItsLastPlace(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	teams := make([]uuid.UUID, 5)
	for index := range teams {
		teams[index] = uuid.Must(uuid.NewV7())
	}
	now := time.Now().UTC()
	q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(publicConfig(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 3, UpdatedAt: now}, nil).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, CreatedAt: now, TeamID: uuid.NullUUID{UUID: teams[4], Valid: true}}, nil).AnyTimes()
	q.EXPECT().ListEventScoreboard(gomock.Any(), gomock.Any()).DoAndReturn(func(context.Context, postgres.ListEventScoreboardParams) ([]postgres.ListEventScoreboardRow, error) {
		rows := make([]postgres.ListEventScoreboardRow, 0, len(teams))
		for index, team := range teams {
			rows = append(rows, postgres.ListEventScoreboardRow{TeamID: team, TeamName: "Team", Points: int64(500 - index*100), Solved: 1})
		}
		return rows, nil
	}).AnyTimes()
	q.EXPECT().ListEventScoreTimeline(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventStages(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().GetEventContentStatistics(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentStatisticsRow{}, nil).AnyTimes()

	layout := eventContentModel.DefaultLiveLayout()
	layout.Widgets = []eventContentModel.LiveWidget{{ID: "table", Type: "table", X: 1, Y: 1, W: 8, H: 6, Props: map[string]json.RawMessage{"limit": json.RawMessage("2")}}}

	own, err := uc.GetResultsSnapshot(context.Background(), eventID, resultsViaBlockOf(q, eventID, event.ResultsAccess{UserID: &userID, Role: rbac.RoleUser}, layout), false)
	if err != nil || len(own.Scoreboard) != 3 || own.Scoreboard[2].TeamID != teams[4] || own.Scoreboard[2].Rank != 5 || own.Scoreboard[2].Points != 100 {
		t.Fatalf("the participant reads two places and the own team: %+v, %v", own.Scoreboard, err)
	}
	guest, err := uc.GetResultsSnapshot(context.Background(), eventID, resultsViaBlockOf(q, eventID, event.ResultsAccess{}, layout), false)
	if err != nil || len(guest.Scoreboard) != 2 {
		t.Fatalf("a guest reads only the two places: %+v, %v", guest.Scoreboard, err)
	}
}
