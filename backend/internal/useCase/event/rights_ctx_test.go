package event_test

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// staffRights gives the person everything at the event while holds says so.
type staffRights struct {
	event, person uuid.UUID
	holds         func() bool
}

func (s staffRights) Grants(_ context.Context, user uuid.UUID) (rights.Grants, error) {
	if user != s.person || (s.holds != nil && !s.holds()) {
		return rights.Grants{}, nil
	}
	return rights.Grants{Events: map[uuid.UUID][]rights.Grant{s.event: {{Full: true}}}}, nil
}

// anyStaff gives every person everything at the event.
type anyStaff uuid.UUID

func (a anyStaff) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{Events: map[uuid.UUID][]rights.Grant{uuid.UUID(a): {{Full: true}}}}, nil
}

func withAnyStaff(ctx context.Context, eventID uuid.UUID) context.Context {
	return rights.WithChecker(ctx, rights.NewChecker(anyStaff(eventID), rights.FactorsOff, nil))
}

// everything gives every person every right.
type everything struct{}

func (everything) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}

// withStaff puts on the context the checker of a request in which the person holds the event while holds says so.
func withStaff(ctx context.Context, eventID, person uuid.UUID, holds func() bool) context.Context {
	return rights.WithChecker(ctx, rights.NewChecker(staffRights{event: eventID, person: person, holds: holds}, rights.FactorsOff, nil))
}
