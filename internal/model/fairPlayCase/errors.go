package fairPlayCaseModel

import (
	"github.com/cybericebox/backend/pkg/err"

	"github.com/cybericebox/backend/internal/model"
)

// EventObjectCode detail codes 110-114 belong to fair play cases (see internal/model/event/errors.go for the others).
var (
	// ErrFairPlayCaseNotFound: no such case in this event.
	ErrFairPlayCaseNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventObjectCode).
				WithMessage("Fair play case not found").WithDetailCode(110)
	// ErrFairPlayCaseDecided: a decided case is not decided again.
	ErrFairPlayCaseDecided = err.ErrConflict.WithObjectCode(model.EventObjectCode).
				WithMessage("The case is already decided").WithDetailCode(111)
	// ErrFairPlayOutcomeUnavailable: the outcome is not applied by the platform yet, or is not one of the six.
	ErrFairPlayOutcomeUnavailable = err.ErrInvalidData.WithObjectCode(model.EventObjectCode).
					WithMessage("This outcome is not available").WithDetailCode(112)
	// ErrFairPlayReasonInvalid: a decision other than "nothing" needs a reason, and it is not longer than the log keeps.
	ErrFairPlayReasonInvalid = err.ErrInvalidData.WithObjectCode(model.EventObjectCode).
					WithMessage("The reason is missing or too long").WithDetailCode(113)
	// ErrFairPlayTargetInvalid: annulling an answer names a team of the case and one of its tasks.
	ErrFairPlayTargetInvalid = err.ErrInvalidData.WithObjectCode(model.EventObjectCode).
					WithMessage("The team and the task to annul must be given and the team must be in the case").WithDetailCode(114)
)
