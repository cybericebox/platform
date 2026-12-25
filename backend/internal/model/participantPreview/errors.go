package participantPreviewModel

import (
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// next free detail code: 7
var (
	ErrTypedSettingsRequired = err.ErrInvalidData.WithObjectCode(model.ParticipantPreviewObjectCode).WithMessage("Use participant preview settings to select published exercises").WithDetailCode(4)
	ErrUnavailable           = err.ErrObjectNotFound.WithObjectCode(model.ParticipantPreviewObjectCode).WithMessage("Preview selection or active run not found").WithDetailCode(1)
	ErrInvalid               = err.ErrInvalidData.WithObjectCode(model.ParticipantPreviewObjectCode).WithMessage("Preview requires unique published exercises and fixed variants").WithDetailCode(2)
	ErrStartRequired         = err.ErrConflict.WithObjectCode(model.ParticipantPreviewObjectCode).WithMessage("Start the preview laboratory first").WithDetailCode(3)
	ErrStarting              = err.ErrConflict.WithObjectCode(model.ParticipantPreviewObjectCode).WithMessage("The preview laboratory is starting, wait until it is ready").WithDetailCode(6)
)
