// Package eventManager answers what a person may do in one event, by the rights of the roles. It deliberately takes
// the event ID explicitly and never derives it from Origin or Host.
package eventManager

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
)

// Require refuses a person who does not hold the right at the event. A request without a checker (nobody signed in) is
// refused the same way, so the answer never tells who takes part in an event.
func Require(ctx context.Context, eventID, userID uuid.UUID, right rights.Right) error {
	ok, err := rights.Can(ctx, userID, right, rights.Event(eventID))
	if err != nil {
		return err
	}
	if !ok {
		return eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return nil
}

// RequireRead refuses a person who may not open the management of the event.
func RequireRead(ctx context.Context, eventID, userID uuid.UUID) error {
	return Require(ctx, eventID, userID, rights.EventOpen)
}

// EventKeys lists the event keys of the panel that the rights of the person stand for (authz.EventKeysOf).
func EventKeys(ctx context.Context, eventID, userID uuid.UUID) ([]authz.Key, error) {
	c, ok := rights.From(ctx)
	if !ok {
		return nil, nil
	}
	access, err := c.Access(ctx, userID, rights.Event(eventID))
	if err != nil {
		return nil, err
	}
	return authz.EventKeysOf(access.Active), nil
}
