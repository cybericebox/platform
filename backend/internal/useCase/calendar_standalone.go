package useCase

import (
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/infrastructureAgentRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/resourceCalendarRepo"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

// NewStandaloneCalendar is the resource calendar for a one-off command outside the daemon (the test-data seeder): it books for
// an event by the same rules. It has no live usage of the laboratories, so it serves only an event that nothing runs for yet.
func NewStandaloneCalendar(queries *postgres.Queries, uow *postgres.UoWFactory, events *eventUseCase.EventUseCase, config calendarUseCase.Config) *calendarUseCase.ResourceCalendarUseCase {
	return calendarUseCase.New(calendarUseCase.Dependencies{
		Store: resourceCalendarRepo.New(queries), Tx: calendarTx{uow: postgres.NewUnitOfWorker[resourceCalendarRepo.Queries](uow)},
		Agents: infrastructureAgentRepo.New(queries), Events: eventRepo.New(queries), Configs: eventConfigRepo.New(queries),
		Planner: calendarNeeds{events: events}, Config: config,
	})
}
