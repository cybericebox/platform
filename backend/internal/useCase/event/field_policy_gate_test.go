package event

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
)

// Unfilled fields close the tasks only when the organizer chose both «required from everyone» and to block.
func TestFieldsBlockingBlocksOnlyUnderTheBlockingPolicy(t *testing.T) {
	eventID, userID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, tc := range []struct {
		name                         string
		missing                      int32
		requireExisting, blockPolicy bool
		wantBlocked                  bool
		expectFormRead               bool
	}{
		{name: "gaps under the blocking policy", missing: 1, requireExisting: true, blockPolicy: true, wantBlocked: true, expectFormRead: true},
		{name: "gaps but blocking is off", missing: 2, requireExisting: true, blockPolicy: false, expectFormRead: true},
		{name: "gaps but only new registrations are asked", missing: 1, requireExisting: false, blockPolicy: true, expectFormRead: true},
		{name: "nothing missing never reads the form", missing: 0, requireExisting: true, blockPolicy: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := postgresMocks.NewMockQuerier(gomock.NewController(t))
			allowJournal(q)
			q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), postgres.GetEventParticipantFieldsMissingParams{EventID: eventID, UserID: userID}).Return(tc.missing, nil)
			if tc.expectFormRead {
				q.EXPECT().GetLatestEventFormVersion(gomock.Any(), eventID).Return(postgres.EventFormVersion{
					EventID: eventID, Version: 2, Enabled: true, Required: true, RequireExisting: tc.requireExisting, BlockSubmissions: tc.blockPolicy, Document: []byte(`{"blocks":[]}`),
				}, nil)
			}
			{
				q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil)
			}
			items, err := fieldsBlocking(context.Background(), eventFormRepo.New(q), eventTeamRepo.New(q), eventID, userID, teamID)
			if tc.wantBlocked != (len(items) > 0) {
				t.Fatalf("blocked = %v, items = %v, err = %v", tc.wantBlocked, items, err)
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestFieldsBlockingBlocksOnTeamFieldsToo(t *testing.T) {
	eventID, userID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil)
	q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), postgres.GetEventTeamFieldsMissingParams{EventID: eventID, TeamID: teamID}).Return(int32(2), nil)
	q.EXPECT().GetEventTeamFieldConfig(gomock.Any(), eventID).Return(postgres.EventTeamFieldConfig{
		EventID: eventID, Enabled: true, Required: true, RequireExisting: true, BlockSubmissions: true, Document: []byte(`{"blocks":[]}`),
	}, nil)
	items, err := fieldsBlocking(context.Background(), eventFormRepo.New(q), eventTeamRepo.New(q), eventID, userID, teamID)
	if err != nil || len(items) != 1 || items[0].Kind != BlockingFields || items[0].Slug != "team" {
		t.Fatalf("a team with unfilled required fields must close the tasks: %v %v", items, err)
	}
}

func TestFieldsBlockingIgnoresEventsWithoutFields(t *testing.T) {
	eventID, userID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), pgx.ErrNoRows)
	q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), pgx.ErrNoRows)
	if items, err := fieldsBlocking(context.Background(), eventFormRepo.New(q), eventTeamRepo.New(q), eventID, userID, teamID); err != nil || len(items) != 0 {
		t.Fatalf("no rows must not block: %v %v", items, err)
	}
}
