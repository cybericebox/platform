package model

import "github.com/cybericebox/platform/backend/pkg/err"

var ErrPlatform = err.ErrInternal.WithObjectCode(PlatformObjectCode)
