package event

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

func resultsBlockFixture(t *testing.T, visibility eventContentModel.PageVisibility, published bool) (*EventUseCase, uuid.UUID, uuid.UUID) {
	t.Helper()
	eventID, screenID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	document, err := json.Marshal(eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "res", Type: eventContentModel.BlockResults, ScreenID: screenID.String()},
		{ID: "txt", Type: eventContentModel.BlockType("text")},
	}})
	require.NoError(t, err)
	row := postgres.EventPage{ID: uuid.Must(uuid.NewV7()), EventID: eventID, Slug: "results", Document: document, Visibility: int16(visibility)}
	if published {
		row.PublishedAt = pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true}
	}
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().GetEventPageBySlug(gomock.Any(), postgres.GetEventPageBySlugParams{EventID: eventID, Slug: "results"}).Return(row, nil).AnyTimes()
	q.EXPECT().GetEventPageBySlug(gomock.Any(), gomock.Any()).Return(postgres.EventPage{}, pgx.ErrNoRows).AnyTimes()
	layout, err := json.Marshal(eventContentModel.DefaultLiveLayout())
	require.NoError(t, err)
	q.EXPECT().GetEventLiveScreen(gomock.Any(), postgres.GetEventLiveScreenParams{ID: screenID, EventID: eventID}).
		Return(postgres.EventLiveScreen{ID: screenID, EventID: eventID, Name: "main", Layout: layout}, nil).AnyTimes()
	q.EXPECT().GetEventLiveScreen(gomock.Any(), gomock.Any()).Return(postgres.EventLiveScreen{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().ListEventPages(gomock.Any(), eventID).Return([]postgres.EventPage{row}, nil).AnyTimes()
	return NewEventUseCase(Dependencies{Repo: q}), eventID, screenID
}

func TestBlockDisplayFollowsPageVisibilityAndBlockType(t *testing.T) {
	approved := resultsPolicy{participant: &participantModel.Participant{Status: participantModel.StatusApproved}}
	guest := resultsPolicy{}

	uc, eventID, screenID := resultsBlockFixture(t, eventContentModel.PageVisibilityPublic, true)
	display, err := uc.blockDisplay(context.Background(), eventID, ResultsBlockRef{Slug: "results", BlockID: "res"}, guest)
	require.NoError(t, err)
	require.Equal(t, screenID, display.ID)

	for name, ref := range map[string]ResultsBlockRef{
		"another block type": {Slug: "results", BlockID: "txt"},
		"unknown block":      {Slug: "results", BlockID: "nope"},
		"unknown page":       {Slug: "other", BlockID: "res"},
	} {
		_, err = uc.blockDisplay(context.Background(), eventID, ref, approved)
		require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err(), name)
	}

	uc, eventID, _ = resultsBlockFixture(t, eventContentModel.PageVisibilityParticipant, true)
	ref := ResultsBlockRef{Slug: "results", BlockID: "res"}
	_, err = uc.blockDisplay(context.Background(), eventID, ref, guest)
	require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err())
	_, err = uc.blockDisplay(context.Background(), eventID, ref, approved)
	require.NoError(t, err)

	uc, eventID, _ = resultsBlockFixture(t, eventContentModel.PageVisibilityPublic, false)
	_, err = uc.blockDisplay(context.Background(), eventID, ref, approved)
	require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err())
}

func TestResultsScopeByReader(t *testing.T) {
	uc, eventID, _ := resultsBlockFixture(t, eventContentModel.PageVisibilityPublic, true)
	ctx := context.Background()

	scope, err := uc.resultsScope(ctx, eventID, ResultsAccess{}, resultsPolicy{manager: true})
	require.NoError(t, err)
	require.False(t, scope.cut, "staff read everything")

	scope, err = uc.resultsScope(ctx, eventID, ResultsAccess{}, resultsPolicy{})
	require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err())
	require.True(t, scope.cut)

	scope, err = uc.resultsScope(ctx, eventID, ResultsAccess{Block: &ResultsBlockRef{Slug: "results", BlockID: "res"}}, resultsPolicy{})
	require.NoError(t, err)
	require.True(t, scope.cut)
	require.Equal(t, eventContentModel.DefaultLiveLayout().DataNeeds(eventContentModel.LiveSceneRunning), scope.layout.DataNeeds(eventContentModel.LiveSceneRunning), "the block reads what its screen shows")
}

func TestValidateResultsBlocksNeedsAScreenOfTheEvent(t *testing.T) {
	uc, eventID, screenID := resultsBlockFixture(t, eventContentModel.PageVisibilityPublic, true)
	ctx := context.Background()
	own := eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "a", Type: eventContentModel.BlockResults, ScreenID: screenID.String()}}}
	require.NoError(t, uc.validateResultsBlocks(ctx, eventID, own))

	foreign := eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "a", Type: eventContentModel.BlockResults, ScreenID: uuid.Must(uuid.NewV7()).String()}}}
	require.ErrorIs(t, uc.validateResultsBlocks(ctx, eventID, foreign), eventContentModel.ErrPageInvalid.WithError(nil).Err())
}
