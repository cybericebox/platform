// Package eventStaffModel holds the errors of the staff of an event: who holds a role at the event, until when, and the
// invitations that become a grant when the address signs in (access-control spec §6.4).
package eventStaffModel

import (
	"net/http"

	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// EventStaffObjectCode: the detail codes start at 1 and stay below 100. Next free detail code: 17 (8 is unused).
//
//nolint:gochecknoglobals,mnd // the error registry: one var per code, parsed by tools/errorcatalog
var (
	// ErrStaffNotFound: no such row of the staff in this event (a grant or an invitation of another event is the same answer).
	ErrStaffNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The staff member was not found").WithDetailCode(1)
	// ErrOwnerProtected: the owner of an event changes only by passing the event on.
	ErrOwnerProtected = err.ErrForbidden.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The owner of the event changes only by passing the event on").WithDetailCode(2)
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
	// ErrAlreadyHead: the person is the owner of the event already.
	ErrAlreadyHead = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
			WithMessage("This person is the owner of the event already").WithDetailCode(12)
	// ErrHeadReasonRequired: a head changed by somebody else than the head is changed with a reason.
	ErrHeadReasonRequired = err.ErrInvalidData.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("A reason is required to change the owner of the event").WithDetailCode(13)
	// ErrHeadReasonTooLong: the reason does not fit the journal.
	ErrHeadReasonTooLong = err.ErrInvalidData.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("The reason is too long").WithDetailCode(14)
	// ErrHeadOfActiveEvents: an account is not deleted while it is the head of an event that is not archived; the
	// context names the events.
	ErrHeadOfActiveEvents = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
				WithMessage("Pass the event on to another owner first").WithDetailCode(15)
	// ErrUserHeadOfActiveEvents: the same, told to an administrator who deletes the account of somebody else.
	ErrUserHeadOfActiveEvents = err.ErrConflict.WithObjectCode(model.EventStaffObjectCode).
					WithMessage("This person is the owner of the events: {events}. Appoint another owner first").WithDetailCode(16)
)
