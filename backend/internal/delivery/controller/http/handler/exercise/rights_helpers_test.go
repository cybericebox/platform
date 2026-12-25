package exercise_test

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// fullRights gives every person every right; a test of a refusal names its own holders.
type fullRights struct{}

func (fullRights) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}

// everyRight is the checker of the tests that are not about access.
func everyRight() *rights.Checker { return rights.NewChecker(fullRights{}, rights.FactorsOff, nil) }
