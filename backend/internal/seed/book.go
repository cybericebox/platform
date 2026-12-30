package seed

import (
	"context"
	"fmt"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
	platformUseCase "github.com/cybericebox/platform/backend/internal/useCase"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

// bookedTeams is the stand event's three teams, the moderators and room for a team or two more.
const bookedTeams = 6

// Book reserves the laboratory resources of the seeded event, as an admin does in the resource calendar: the labs of an event
// start only under its reservation. A laboratory must be connected and have reported what it holds.
func (s *Seeder) Book(ctx context.Context, eventID uuid.UUID, config calendarUseCase.Config) error {
	event, err := s.events.GetByID(ctx, eventID)
	if err != nil {
		return fmt.Errorf("get event: %w", err)
	}
	calendar := platformUseCase.NewStandaloneCalendar(s.deps.Queries, postgres.NewUoWFactory(s.deps.Pool), s.eventUC, config)
	// Generous on purpose: this command has no live laboratory fleet to size the pods of a team's group by, and the
	// moderators' stand is one more team.
	teams, perTeam := bookedTeams, resourcesModel.Amount{CPUMillicores: 2000, MemoryBytes: 4 << 30}
	result, err := calendar.SetEventResourceReservation(ctx, eventID, calendarUseCase.EventReservationInput{Teams: &teams, PerTeam: &perTeam}, event.CreatedBy.UUID)
	if err != nil {
		return fmt.Errorf("book the laboratory resources: %w", err)
	}
	s.logf("resources booked: %d teams", result.Reservation.Teams)
	return nil
}
