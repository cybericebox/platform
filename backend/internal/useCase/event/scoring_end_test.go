package event

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// A task scored by time on its own needs the end of the last part as much as the event's own way does.
func TestATaskScoredByTimeKeepsTheEndOfTheLastPart(t *testing.T) {
	opens := time.Date(2027, 1, 1, 10, 0, 0, 0, time.UTC)
	closes := opens.Add(time.Hour)
	ctx, id := context.Background(), uuid.Must(uuid.NewV7())
	open := []eventModel.Stage{{ID: uuid.Must(uuid.NewV7()), OpensAt: opens}}
	ended := []eventModel.Stage{{ID: uuid.Must(uuid.NewV7()), OpensAt: opens, ClosesAt: &closes}}

	repo := postgresMocks.NewMockQuerier(gomock.NewController(t))
	repo.EXPECT().EventTasksUseTimeDecay(ctx, id).Return(true, nil)
	require.ErrorIs(t, checkTaskDecayHasEnd(ctx, repo, eventModel.Event{ID: id}, open), eventModel.ErrEventScoringNeedsPartEnd.Err())
	// Nothing to ask while the last part ends, or while every task is made to score the event's way.
	require.NoError(t, checkTaskDecayHasEnd(ctx, repo, eventModel.Event{ID: id}, ended))
	require.NoError(t, checkTaskDecayHasEnd(ctx, repo, eventModel.Event{ID: id, ForceEventScoring: true}, open))
}
