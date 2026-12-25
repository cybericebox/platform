package event_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// resultsViaBlock makes access read results the way a page reader does: through
// a results block of a published public page whose screen is the default one.
func resultsViaBlock(q *postgresMocks.MockQuerier, eventID uuid.UUID, access event.ResultsAccess) event.ResultsAccess {
	return resultsViaBlockOf(q, eventID, access, defaultScreenLayout())
}

// resultsViaBlockOf is resultsViaBlock for a screen with the given layout.
func resultsViaBlockOf(q *postgresMocks.MockQuerier, eventID uuid.UUID, access event.ResultsAccess, screenLayout eventContentModel.LiveLayout) event.ResultsAccess {
	screenID := uuid.Must(uuid.NewV7())
	document, err := json.Marshal(eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "res", Type: eventContentModel.BlockResults, ScreenID: screenID.String()}}})
	if err != nil {
		panic(err)
	}
	q.EXPECT().GetEventPageBySlug(gomock.Any(), postgres.GetEventPageBySlugParams{EventID: eventID, Slug: "results"}).Return(postgres.EventPage{
		ID: uuid.Must(uuid.NewV7()), EventID: eventID, Slug: "results", Document: document, Visibility: int16(eventContentModel.PageVisibilityPublic),
		PublishedAt: pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true},
	}, nil).AnyTimes()
	expectScreen(q, eventID, screenID, screenLayout)
	access.Block = &event.ResultsBlockRef{Slug: "results", BlockID: "res"}
	return access
}

// resultsViaScreenLink is the read of a screen opened with its link: the link
// belongs to a screen with the default layout.
func resultsViaScreenLink(q *postgresMocks.MockQuerier, eventID uuid.UUID) event.ResultsAccess {
	screenID := uuid.Must(uuid.NewV7())
	token := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	q.EXPECT().GetEventLiveScreenLinkByTokenHash(gomock.Any(), eventContentModel.HashLiveScreenToken(token)).Return(postgres.EventLiveScreenLink{
		ID: uuid.Must(uuid.NewV7()), EventID: eventID, ScreenID: screenID, TokenHash: eventContentModel.HashLiveScreenToken(token), CreatedAt: time.Now(),
	}, nil).AnyTimes()
	expectDefaultScreen(q, eventID, screenID)
	access := event.LiveScreenResultsAccess
	access.ScreenToken = token
	return access
}

func expectDefaultScreen(q *postgresMocks.MockQuerier, eventID, screenID uuid.UUID) {
	expectScreen(q, eventID, screenID, defaultScreenLayout())
}

// A chart of twenty lines and the team count: places and solves, no task counts.
func defaultScreenLayout() eventContentModel.LiveLayout {
	screenLayout := eventContentModel.DefaultLiveLayout()
	screenLayout.Widgets = []eventContentModel.LiveWidget{{ID: "chart", Type: "chart", X: 1, Y: 1, W: 8, H: 6, Props: map[string]json.RawMessage{"lines": json.RawMessage("20")}},
		{ID: "facts", Type: "facts", X: 9, Y: 1, W: 4, H: 2, Props: map[string]json.RawMessage{"items": json.RawMessage(`["teams"]`)}}}
	return screenLayout
}

func expectScreen(q *postgresMocks.MockQuerier, eventID, screenID uuid.UUID, screenLayout eventContentModel.LiveLayout) {
	layout, err := json.Marshal(screenLayout)
	if err != nil {
		panic(err)
	}
	q.EXPECT().GetEventLiveScreen(gomock.Any(), postgres.GetEventLiveScreenParams{ID: screenID, EventID: eventID}).
		Return(postgres.EventLiveScreen{ID: screenID, EventID: eventID, Name: "main", Layout: layout}, nil).AnyTimes()
}

var _ = pgx.ErrNoRows
