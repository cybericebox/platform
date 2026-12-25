package teamChallengeModel

import (
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

var ErrTeamChallengeInvalid = err.ErrInvalidData.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Team task materialization data is invalid").WithDetailCode(9)

var ErrTeamChallengeTransition = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Team task readiness transition is invalid").WithDetailCode(10)

var ErrTeamChallengePrerequisites = err.ErrConflict.WithObjectCode(model.EventChallengeObjectCode).
	WithMessage("Task prerequisites are not solved").WithDetailCode(12)
