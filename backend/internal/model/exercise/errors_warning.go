package exerciseModel

import (
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// The warnings of a module: codes for what is told and refuses nothing (see warnings.go).
var (
	ErrWarnOwnAddressInPlatformRange = err.ErrInvalidData.WithObjectCode(model.ExerciseWarningObjectCode).
						WithMessage("The address is in the range the platform gives lab networks from").
						WithDetailCode(1)
	ErrWarnLayoutUnknownName = err.ErrInvalidData.WithObjectCode(model.ExerciseWarningObjectCode).
					WithMessage("The schema picture names a device, port or icon that does not exist").
					WithDetailCode(2)
	ErrWarnDHCPWithoutServer = err.ErrInvalidData.WithObjectCode(model.ExerciseWarningObjectCode).
					WithMessage("The interface takes its address over DHCP and no gateway of its network serves it").
					WithDetailCode(3)
)
