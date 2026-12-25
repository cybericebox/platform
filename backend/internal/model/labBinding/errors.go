package labBindingModel

import (
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

var ErrLabBindingInvalid = err.ErrInvalidData.WithObjectCode(model.InfrastructureObjectCode).WithMessage("Lab binding data is invalid").WithDetailCode(2)
