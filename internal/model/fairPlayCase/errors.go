package fairPlayCaseModel

import (
	"github.com/cybericebox/backend/pkg/err"

	"github.com/cybericebox/backend/internal/model"
)

// The errors of fair play have an object code of their own (model.FairPlayObjectCode); the detail codes start at 1 and stay below 100.
var (
	// ErrFairPlayCaseNotFound: no such case in this event.
	ErrFairPlayCaseNotFound = err.ErrObjectNotFound.WithObjectCode(model.FairPlayObjectCode).
				WithMessage("Fair play case not found").WithDetailCode(1)
	// ErrFairPlayCaseDecided: a decided case is not decided again.
	ErrFairPlayCaseDecided = err.ErrConflict.WithObjectCode(model.FairPlayObjectCode).
				WithMessage("The case is already decided").WithDetailCode(2)
	// ErrFairPlayOutcomeUnavailable: the outcome is not applied by the platform yet, or is not one of the six.
	ErrFairPlayOutcomeUnavailable = err.ErrInvalidData.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("This outcome is not available").WithDetailCode(3)
	// ErrFairPlayReasonInvalid: a decision other than "nothing" needs a reason, and it is not longer than the log keeps.
	ErrFairPlayReasonInvalid = err.ErrInvalidData.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("The reason is missing or too long").WithDetailCode(4)
	// ErrFairPlayTargetInvalid: annulling an answer names a team of the case and one of its tasks.
	ErrFairPlayTargetInvalid = err.ErrInvalidData.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("The team and the task to annul must be given and the team must be in the case").WithDetailCode(5)
)
