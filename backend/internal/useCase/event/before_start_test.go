package event_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/eventContent/testutil"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An event started by the button that was never pressed: its planned end passes and it reads as finished, yet nothing
// of it was ever open.
func TestNeverStartedEventKeepsItsBoardClosed(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, userID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	row := startedEvent(eventID, now)
	row.StartMode = int16(eventModel.StartByButton)
	row.PublishAt, row.StartAt = now.Add(-3*time.Hour), now.Add(-2*time.Hour)
	row.FinishAt = pgtype.Timestamptz{Time: now.Add(-time.Minute), Valid: true}
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(row, nil).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, TeamID: uuid.NullUUID{UUID: teamID, Valid: true}, CreatedAt: now}, nil).AnyTimes()
	q.EXPECT().GetEventTeamAdmitted(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	q.EXPECT().GetEventTeamFormed(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	q.EXPECT().GetEventTeamStanding(gomock.Any(), gomock.Any()).Return(postgres.GetEventTeamStandingRow{}, nil).AnyTimes()
	q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()
	q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()

	ctx, moduleID, fileID, challengeID := context.Background(), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	refused := eventModel.ErrEventRuntimeNotOpen.Err()
	_, err := uc.ListOwnBoard(ctx, eventID, userID)
	require.ErrorIs(t, err, refused, "board")
	_, _, err = uc.StreamOwnBigTaskCover(ctx, eventID, userID, moduleID)
	require.ErrorIs(t, err, refused, "module cover")
	_, _, err = uc.StreamOwnBigTaskFile(ctx, eventID, userID, moduleID, fileID)
	require.ErrorIs(t, err, refused, "module file")
	_, _, err = uc.StreamOwnChallengeAttachment(ctx, eventID, userID, challengeID, fileID)
	require.ErrorIs(t, err, refused, "attachment")
	_, _, err = uc.StreamOwnChallengeMedia(ctx, eventID, userID, challengeID, fileID)
	require.ErrorIs(t, err, refused, "media")
}

func TestTaskFactsBeforeTheStartOnlyWhereAWidgetShowsThem(t *testing.T) {
	for _, tc := range []struct {
		name          string
		started       bool
		widget        string
		count, points bool
	}{
		{"before the start, a table without flags", false, "table", false, false},
		{"before the start, a table with flags", false, "flags", true, false},
		{"before the start, the facts", false, "facts", true, false},
		{"after the start", true, "table", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			uc := event.NewEventUseCase(event.Dependencies{Repo: q})
			eventID, now := uuid.Must(uuid.NewV7()), time.Now().UTC()
			row := notStartedEvent(eventID, now)
			if tc.started {
				row = startedEvent(eventID, now)
			}
			q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(postgres.EventConfig{EventID: eventID, ScoreboardVisibility: int16(eventConfigModel.VisibilityPublic), CreatedAt: now, UpdatedAt: pgtype.Timestamptz{Time: now, Valid: true}}, nil).AnyTimes()
			q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(row, nil).AnyTimes()
			q.EXPECT().GetEventResultRevision(gomock.Any(), eventID).Return(postgres.GetEventResultRevisionRow{Revision: 1, UpdatedAt: now}, nil).AnyTimes()
			q.EXPECT().ListEventScoreboard(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().ListEventScoreTimeline(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().ListEventStages(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().ListEventPages(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().ListEventBigTaskQuestions(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().GetEventContentStatistics(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentStatisticsRow{PublishedFlagCount: 7, PublishedMaxPoints: 3500}, nil).AnyTimes()
			access := screenWith(q, eventID, tc.widget)
			got, err := uc.GetResultsSnapshot(context.Background(), eventID, access, true)
			require.NoError(t, err)
			require.Equal(t, tc.count, got.Tasks != nil, "tasks")
			require.Equal(t, tc.points, got.MaxPoints != nil, "max points")
		})
	}
}

// A block shown by the start, with a picture only it uses: neither is sent before the start.
func TestBlocksAndPicturesAwaitTheirTime(t *testing.T) {
	for _, tc := range []struct {
		name        string
		started     bool
		participant bool
	}{{name: "before the start"}, {name: "after the start", started: true}, {name: "participant before the start", participant: true}} {
		started := tc.started
		t.Run(tc.name, func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			eventID, fileID, plainID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			media := &brandMediaFake{file: mediaModel.File{ContentType: "image/png"}, contentRefs: map[uuid.UUID][]uuid.UUID{eventID: {fileID, plainID}}}
			uc := event.NewEventUseCase(event.Dependencies{Repo: q, BrandMedia: media})
			now := time.Now().UTC()
			row := notStartedEvent(eventID, now)
			if started {
				row = startedEvent(eventID, now)
			}
			var document eventContentModel.Document
			require.NoError(t, json.Unmarshal(testutil.DocumentWithBinding("after", "LATER {{event.isStarted}}", "event.isStarted", "boolean"), &document))
			document.Blocks[0].Visibility = []eventContentModel.VisibilityCondition{{Variable: "event.isStarted", Operator: "equals", Value: true}}
			document.Blocks = append(document.Blocks, eventContentModel.Block{ID: "pic", Type: eventContentModel.BlockBanner, ImageSource: "custom",
				ImageURL:   "/api/events/" + eventID.String() + "/content-images/" + fileID.String(),
				Variables:  []eventContentModel.VariableBinding{{Name: "event.isStarted", Format: eventContentModel.VariableFormatBoolean}},
				Visibility: document.Blocks[0].Visibility})
			raw, err := json.Marshal(document)
			require.NoError(t, err)
			layout, err := json.Marshal(eventContentModel.DefaultLiveLayout())
			require.NoError(t, err)
			page := postgres.EventPage{ID: uuid.Must(uuid.NewV7()), EventID: eventID, Slug: "about", Title: "About", Visibility: int16(eventContentModel.PageVisibilityPublic),
				Document: raw, PublishedAt: pgtype.Timestamptz{Time: now.Add(-time.Hour), Valid: true}}
			access := event.ContentAccess{Role: rbac.RolePublic}
			if tc.participant {
				userID := uuid.Must(uuid.NewV7())
				access = event.ContentAccess{UserID: &userID, Role: rbac.RoleUser}
				page.Visibility = int16(eventContentModel.PageVisibilityParticipant)
				q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID,
					Status: int16(participantModel.StatusApproved)}, nil).AnyTimes()
				q.EXPECT().ListUnconfirmedEventPageGates(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			}
			q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(row, nil).AnyTimes()
			q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(postgres.EventConfig{EventID: eventID}, nil).AnyTimes()
			q.EXPECT().CountEventTeams(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
			q.EXPECT().CountApprovedEventTeams(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
			q.EXPECT().CountEventParticipants(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
			q.EXPECT().GetEventContentStatistics(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentStatisticsRow{}, nil).AnyTimes()
			q.EXPECT().GetEventContentSettings(gomock.Any(), eventID).Return(postgres.GetEventContentSettingsRow{ID: eventID, LandingDocument: []byte(`{"blocks":[]}`), LiveLayout: layout}, nil).AnyTimes()
			q.EXPECT().GetEventPageBySlug(gomock.Any(), gomock.Any()).Return(page, nil).AnyTimes()
			q.EXPECT().ListEventPages(gomock.Any(), eventID).Return([]postgres.EventPage{page}, nil).AnyTimes()

			got, err := uc.GetPublicEventPage(context.Background(), eventID, "about", access)
			require.NoError(t, err)
			sent, err := json.Marshal(got.Page.Document)
			require.NoError(t, err)
			require.Equal(t, started, strings.Contains(string(sent), "LATER"), "block")
			require.Equal(t, started, strings.Contains(string(sent), fileID.String()), "picture block")
			if !started {
				// Each block keeps its place and tells its moment, and nothing else of itself.
				require.Len(t, got.Page.Document.Blocks, 2)
				for i, block := range got.Page.Document.Blocks {
					require.Equal(t, eventContentModel.Block{ID: document.Blocks[i].ID, Type: eventContentModel.BlockPending, ShowAt: row.StartAt.UTC().Format(time.RFC3339Nano)}, block)
				}
				require.NotNil(t, got.NextChangeAt)
				require.True(t, got.NextChangeAt.Equal(row.StartAt))
			}

			_, err = uc.CheckEventMedia(context.Background(), event.EventMediaContentImage, eventID, fileID)
			if started {
				require.NoError(t, err)
			} else {
				require.ErrorIs(t, err, mediaModel.ErrFileNotFound.Err())
			}
			_, err = uc.CheckEventMedia(context.Background(), event.EventMediaContentImage, eventID, plainID)
			require.NoError(t, err, "a picture no waiting block shows")
		})
	}
}

// screenWith is a screen link whose screen holds one widget.
func screenWith(q *postgresMocks.MockQuerier, eventID uuid.UUID, kind string) event.ResultsAccess {
	widget := eventContentModel.LiveWidget{ID: "w", Type: "table", X: 1, Y: 1, W: 12, H: 8, Props: map[string]json.RawMessage{}}
	switch kind {
	case "flags":
		widget.Props["showFlags"] = json.RawMessage("true")
	case "facts":
		widget.Type = "facts"
	}
	layout := eventContentModel.DefaultLiveLayout()
	layout.Widgets = []eventContentModel.LiveWidget{widget}
	screenID := uuid.Must(uuid.NewV7())
	token := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{9}, 32))
	q.EXPECT().GetEventLiveScreenLinkByTokenHash(gomock.Any(), eventContentModel.HashLiveScreenToken(token)).Return(postgres.EventLiveScreenLink{
		ID: uuid.Must(uuid.NewV7()), EventID: eventID, ScreenID: screenID, TokenHash: eventContentModel.HashLiveScreenToken(token), CreatedAt: time.Now(),
	}, nil).AnyTimes()
	expectScreen(q, eventID, screenID, layout)
	access := event.LiveScreenResultsAccess
	access.ScreenToken = token
	return access
}

// noPageContent is an event whose pages show no picture.
func noPageContent(q *postgresMocks.MockQuerier) {
	q.EXPECT().GetEventContentSettings(gomock.Any(), gomock.Any()).Return(postgres.GetEventContentSettingsRow{LandingDocument: []byte(`{"blocks":[]}`)}, nil).AnyTimes()
	q.EXPECT().ListEventPages(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
}
