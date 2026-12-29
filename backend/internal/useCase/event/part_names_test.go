package event

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// The name of a part that has not opened leaves the server only for staff, or when the organizer chose to show it.
func TestScreenPartsWithholdNamesUntilThePartOpens(t *testing.T) {
	now := time.Date(2026, 10, 19, 12, 0, 0, 0, time.UTC)
	part := func(name string, opens time.Duration, mode eventModel.StartMode) postgres.EventStage {
		return postgres.EventStage{ID: uuid.Must(uuid.NewV7()), Name: name, OpensAt: now.Add(opens), ClosesAt: pgtype.Timestamptz{Time: now.Add(opens + time.Hour), Valid: true}, StartMode: int16(mode)}
	}
	stored := []postgres.EventStage{
		part("Opened", -time.Hour, eventModel.StartBySchedule),
		part("Secret", 2*time.Hour, eventModel.StartBySchedule),
		part("Later", 4*time.Hour, eventModel.StartBySchedule),
		part("Waiting", 6*time.Hour, eventModel.StartByButton),
	}
	for _, tc := range []struct {
		name         string
		staff, shown bool
		want         []string
		next         bool
	}{
		{name: "guests", want: []string{"Opened", "", ""}, next: true},
		{name: "organizer shows the names", shown: true, want: []string{"Opened", "Secret", "Later"}},
		{name: "staff", staff: true, want: []string{"Opened", "Secret", "Later", "Waiting"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := postgresMocks.NewMockQuerier(gomock.NewController(t))
			eventID := uuid.Must(uuid.NewV7())
			q.EXPECT().ListEventStages(gomock.Any(), eventID).Return(stored, nil)
			if !tc.staff {
				q.EXPECT().GetEventPartNamesShown(gomock.Any(), eventID).Return(tc.shown, nil)
			}
			u := &EventUseCase{stages: eventStageRepo.New(q)}

			parts, next, err := u.screenParts(context.Background(), eventID, tc.staff, now)

			require.NoError(t, err)
			names := make([]string, 0, len(parts))
			for i, p := range parts {
				require.Equal(t, i+1, p.Number)
				names = append(names, p.Name)
			}
			require.Equal(t, tc.want, names)
			if !tc.next {
				require.Nil(t, next)
				return
			}
			require.Equal(t, stored[1].OpensAt, *next)
			// At that moment the name is there and the next one is due.
			q.EXPECT().ListEventStages(gomock.Any(), eventID).Return(stored, nil)
			q.EXPECT().GetEventPartNamesShown(gomock.Any(), eventID).Return(false, nil)
			parts, next, err = u.screenParts(context.Background(), eventID, false, *next)
			require.NoError(t, err)
			require.Equal(t, "Secret", parts[1].Name)
			require.Equal(t, stored[2].OpensAt, *next)
		})
	}
}
