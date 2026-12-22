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
	// ErrFairPlayReportNotFound: no such report in this event.
	ErrFairPlayReportNotFound = err.ErrObjectNotFound.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("Report not found").WithDetailCode(6)
	// ErrFairPlayReportLimit: a team has at most MaxOpenReports reports waiting for an answer.
	ErrFairPlayReportLimit = err.ErrConflict.WithObjectCode(model.FairPlayObjectCode).
				WithMessage("The team has too many reports waiting for an answer").WithDetailCode(7)
	// ErrFairPlayReportInvalid: the text is empty or too long, or the kind or the task is not one the team may report on.
	ErrFairPlayReportInvalid = err.ErrInvalidData.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("The report is not valid").WithDetailCode(8)
	// ErrFairPlayReportAnswered: a report is answered once; there is no conversation.
	ErrFairPlayReportAnswered = err.ErrConflict.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("The report is answered already").WithDetailCode(9)
	// ErrFairPlayNoDecision: there is no decision about the team to appeal against.
	ErrFairPlayNoDecision = err.ErrConflict.WithObjectCode(model.FairPlayObjectCode).
				WithMessage("There is no decision about the team to appeal against").WithDetailCode(10)
	// ErrFairPlayAnswerBySameDecider: an appeal is answered by another person than the one who decided, where there is another.
	ErrFairPlayAnswerBySameDecider = err.ErrConflict.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("An appeal is answered by someone other than the person who decided").WithDetailCode(11)
	// ErrFairPlayOwnTeam: nobody decides, revises or answers the appeal of a case of a team they are (or were in this event) a member of.
	ErrFairPlayOwnTeam = err.ErrForbidden.WithObjectCode(model.FairPlayObjectCode).
				WithMessage("A person who is or was a member of a team of the case cannot decide it or answer its appeal").WithDetailCode(12)
	// ErrFairPlayTargetInvalid: annulling an answer names a team of the case and one of its tasks.
	ErrFairPlayTargetInvalid = err.ErrInvalidData.WithObjectCode(model.FairPlayObjectCode).
					WithMessage("The team and the task to annul must be given and the team must be in the case").WithDetailCode(5)
)
