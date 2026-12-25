// Package accessRoleModel holds the errors of the roles and grants of the access model.
package accessRoleModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

// Error-code convention: see internal/model/auth/errors.go. Enforced by `mise run lint:errors`.
//
// AccessRoleObjectCode — next free detail code: 19.
//
//nolint:gochecknoglobals,mnd // the error registry: one var per code, parsed by tools/errorcatalog
var (
	ErrRoleNotFound = err.ErrObjectNotFound.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("Role not found").WithDetailCode(1)
	ErrRoleNameInvalid = err.ErrInvalidData.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("The role name must be 1 to 120 characters and the description at most 1000").WithDetailCode(2)
	ErrRoleNameTaken = err.ErrObjectExists.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("A role with this name already exists").WithDetailCode(3)
	ErrRoleRightsInvalid = err.ErrInvalidData.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("These rights cannot make up this role").WithDetailCode(4)
	ErrRoleFixed = err.ErrConflict.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("This role cannot be changed or removed").WithDetailCode(5)
	ErrRoleInUse = err.ErrConflict.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("The role is given to somebody; take it back first").WithDetailCode(6)
	ErrNotAllowed = err.ErrForbidden.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("You do not have the right to do this").WithDetailCode(7)
	ErrNotHeld = err.ErrForbidden.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("You can only give what you hold yourself").WithDetailCode(8)
	ErrOwnRights = err.ErrForbidden.WithObjectCode(model.AccessRoleObjectCode).
			WithMessage("You cannot change your own rights").WithDetailCode(9)
	ErrLastFullAccess = err.ErrConflict.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("Somebody must always hold full access").WithDetailCode(10)
	ErrRoleNotForObject = err.ErrInvalidData.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("This role cannot be given here").WithDetailCode(11)
	ErrRoleSetElsewhere = err.ErrConflict.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("This role is still set on the account or on the staff page of the event").WithDetailCode(12)
	ErrSubjectNotFound = err.ErrObjectNotFound.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("The person or group was not found").WithDetailCode(13)
	ErrGrantNotFound = err.ErrObjectNotFound.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("The grant was not found").WithDetailCode(14)
	ErrObjectNotFound = err.ErrObjectNotFound.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("The event or exercise was not found").WithDetailCode(15)
	ErrParticipantConflict = err.ErrConflict.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("A participant of the event cannot be given a role at it").WithDetailCode(16)
	ErrExpiryInvalid = err.ErrInvalidData.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("The end of the grant must be in the future").WithDetailCode(17)
	ErrNoAccountForEmail = err.ErrObjectNotFound.WithObjectCode(model.AccessRoleObjectCode).
				WithMessage("This address cannot be added").WithDetailCode(18)
)
