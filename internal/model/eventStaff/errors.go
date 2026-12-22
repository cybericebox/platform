// Package eventStaffModel holds the errors of the staff of an event: who holds a role at the event, until when, and the
// invitations that become a grant when the address signs in (access-control spec §6.4).
package eventStaffModel

import (
	"net/http"

	"github.com/cybericebox/backend/pkg/err"

	"github.com/cybericebox/backend/internal/model"
)

// EventStaffObjectCode: the detail codes start at 1 and stay below 100. Next free detail code: 17 (8, 13 and 14 are unused).
//
//nolint:gochecknoglobals,mnd // the error registry: one var per code, parsed by tools/errorcatalog
var (
	// ErrStaffNotFound: no such row of the staff in this event (a grant or an invitation of another event is the same answer).
	ErrStaffNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The staff member was not found").WithDetailCode(1)
	// ErrOwnerProtected: the owner of an event is never changed.
	ErrOwnerProtected = err.ErrForbidden.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The owner of the event is not changed").WithDetailCode(2)
	// ErrOwnAccess: nobody changes their own roles; the one exception is the owner and the jury role.
	ErrOwnAccess = err.ErrForbidden.WithObjectCode(model.EventStaffObjectCode).
			WithMessage("You cannot change your own access to the event").WithDetailCode(3)
	// ErrUntilUnsupported: the roles of the old model (moderator, observer) have no end date yet.
	ErrUntilUnsupported = err.ErrInvalidData.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("This role cannot have an end date yet").WithDetailCode(4)
	// ErrEmailInvalid: the address is not an address.
	ErrEmailInvalid = err.ErrInvalidData.WithObjectCode(model.EventStaffObjectCode).
			WithMessage("The e-mail address is not valid").WithDetailCode(5)
	// ErrRoleNotOffered: the role is not one the event can give to a person (the owner moves by transfer; platform roles are not here).
	ErrRoleNotOffered = err.ErrInvalidData.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("This role cannot be given at the event").WithDetailCode(6)
	// ErrThroughGroup: the access comes through a group and is changed in the group.
	ErrThroughGroup = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
			WithMessage("This access comes through a group and is changed in the group").WithDetailCode(7)
	// ErrEventNotFound: no such event.
	ErrEventNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The event was not found").WithDetailCode(9)
	// ErrTooManyInvitations: the invitations that wait in one event are capped; the route writes to any address (HTTP 429).
	ErrTooManyInvitations = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("Too many invitations are waiting in this event, withdraw some first").WithDetailCode(10).
				WithHTTPCode(http.StatusTooManyRequests)
	// ErrInvitationTooSoon: the same address was written to a moment ago; a second letter waits for the pause (HTTP 429).
	ErrInvitationTooSoon = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("This address was written to a moment ago, try again later").WithDetailCode(11).
				WithHTTPCode(http.StatusTooManyRequests)
	// ErrAlreadyHead: the event has its owner: the owner of an event is never changed.
	ErrAlreadyHead = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
			WithMessage("The event has an owner already, and the owner is not changed").WithDetailCode(12)
	// ErrHeadOfActiveEvents: an account is not deleted while it owns an event that is not archived; the
	// context names the events.
	ErrHeadOfActiveEvents = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The account owns events that are not archived yet").WithDetailCode(15)
	// ErrUserHeadOfActiveEvents: the same, told to an administrator who deletes the account of somebody else.
	ErrUserHeadOfActiveEvents = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
					WithMessage("This person owns events that are not archived yet").WithDetailCode(16)
)
