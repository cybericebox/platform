package eventChallengeModel

import (
	"github.com/cybericebox/platform/backend/pkg/err"

	"github.com/cybericebox/platform/backend/internal/model"
)

var (
	ErrEventChallengeIdentityInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Identifiers of the event task and of its item are required").WithDetailCode(1)
	ErrEventChallengePointsInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Event task points must be from 1 to 999").WithDetailCode(2)
	ErrEventChallengeNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Event task not found").WithDetailCode(3)
	ErrEventChallengeHintCostsInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Hint costs must name hints of this task and be 0-10000").WithDetailCode(31)
	ErrEventChallengeWrongMarkComment = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
						WithMessage("Say what is wrong with the task, up to 500 characters").WithDetailCode(35)
	ErrEventChallengeHintNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Hint not found").WithDetailCode(32)
	ErrEventChallengeHintsDisabled = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
					WithMessage("Hints are not enabled for this task").WithDetailCode(33)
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
