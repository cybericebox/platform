package eventExerciseModel

import (
	"github.com/cybericebox/backend/pkg/err"

	"github.com/cybericebox/backend/internal/model"
)

var (
	ErrEventExerciseIdentityInvalid = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Event, module, and version identifiers are required").WithDetailCode(1)
	ErrEventExerciseVariantModeInvalid = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
						WithMessage("Event module variant mode is invalid").WithDetailCode(2)
	ErrEventExerciseExists = err.ErrObjectExists.WithObjectCode(model.EventExerciseObjectCode).
				WithMessage("Module is already attached to this event").WithDetailCode(3)
	ErrEventExerciseNotFound = err.ErrObjectNotFound.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Event module not found").WithDetailCode(4)
	ErrEventExerciseVersionNotPublished = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
						WithMessage("Only a published module version can be attached").WithDetailCode(5)
	ErrEventExerciseNotActive = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Event module revision is no longer active").WithDetailCode(6)
	ErrEventExerciseVersionMismatch = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Replacement version belongs to a different module").WithDetailCode(7)
	ErrEventExerciseInfrastructureNotAllowed = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
							WithMessage("Modules with infrastructure are not allowed for this event").WithDetailCode(8)
	ErrEventExerciseTaskHasAttempts = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("The new version removes a task that teams already attempted").WithDetailCode(9)
	ErrEventExerciseDetachNeedsConfirm = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
						WithMessage("Teams already attempted this module: confirm to detach it").WithDetailCode(10)
	ErrEventExerciseNotAvailable = err.ErrForbidden.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("This module is not available to the event").WithDetailCode(11)
	ErrEventExerciseNoForkSource = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Only a catalog module can be forked, and only a fork can be reverted").WithDetailCode(12)
	ErrEventExerciseStandsRunning = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Teams are running this module: confirm to recreate their stands").WithDetailCode(13)
	ErrEventExerciseBulkSize = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("Select from 1 to 200 modules").WithDetailCode(14)

	// ErrEventExercisePlacementInvalid: the order, the way a big task opens or its times are wrong (a time is needed for
	// "at a time" and only for it; the closing time follows the opening time).
	ErrEventExercisePlacementInvalid = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
						WithMessage("The place of the module in the event is invalid").WithDetailCode(15)
	// ErrEventExerciseAfterInvalid: the big tasks a task comes after are not valid: itself, a repeat, too many, or not an
	// active big task of this event.
	ErrEventExerciseAfterInvalid = err.ErrInvalidData.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("A module cannot come after itself, a repeated one or one that is not in this event").WithDetailCode(16)
	// ErrEventExerciseAfterCycle: the big tasks would wait for each other.
	ErrEventExerciseAfterCycle = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("The modules would wait for each other").WithDetailCode(17)
	// ErrEventExerciseNotByButton: only a big task that opens by the button has a button.
	ErrEventExerciseNotByButton = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("This module does not open by the button").WithDetailCode(18)
	// ErrEventExerciseAfterPart: a big task may wait only for a big task every team of it can see and finish before it: one of its own
	// part, or of a part for everybody that does not begin later.
	ErrEventExerciseAfterPart = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("A module can wait only for a module of its own part or of a part for everybody that does not begin later").WithDetailCode(20)
	// ErrEventExerciseNotRunning: the button works while the event and the part of the big task are running.
	ErrEventExerciseNotRunning = err.ErrConflict.WithObjectCode(model.EventExerciseObjectCode).
					WithMessage("The event or the part of this module is not running").WithDetailCode(19)
)

// ContextTeams is the public error context listing the teams (ID and name) whose running stands an update would recreate.
const ContextTeams = "teams"

// ContextModules is the public error context naming the modules the person may not add to an event.
const ContextModules = "modules"
