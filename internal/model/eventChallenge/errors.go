package eventChallengeModel

import (
	"github.com/cybericebox/backend/pkg/err"

	"github.com/cybericebox/backend/internal/model"
)

var (
	ErrEventChallengeIdentityInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Event module and task identifiers are required").WithDetailCode(1)
	ErrEventChallengePointsInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Event task points must be from 1 to 999").WithDetailCode(2)
	ErrEventChallengeNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Event task not found").WithDetailCode(3)
	ErrEventChallengeOrderInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Task order must contain every board task exactly once").WithDetailCode(4)
	ErrEventChallengeHintCostsInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Hint costs must name hints of this task and be 0-10000").WithDetailCode(31)
	ErrEventChallengeHintNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Hint not found").WithDetailCode(32)
	ErrEventChallengeHintsDisabled = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Hints are not enabled for this task").WithDetailCode(33)
	ErrEventChallengeBoardOrderInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Group order must contain every task of the group exactly once").WithDetailCode(35)
	ErrEventChallengePrerequisitesInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Task prerequisites must be distinct tasks from the same board revision").WithDetailCode(8)
	// ErrEventChallengeStageClosed: the task's stage has closed.
	ErrEventChallengeStageClosed = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("The part of this task is closed").WithDetailCode(40)
	ErrEventChallengePrerequisitesCycle = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Task prerequisites form a cycle").WithDetailCode(41)
	// ErrEventChallengeUnscored: only a task answered by a flag has a value, priced hints and a limit of wrong answers.
	ErrEventChallengeUnscored = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("A task without a flag gives no points: it takes no value, hint price or attempt limit").WithDetailCode(43)
)
