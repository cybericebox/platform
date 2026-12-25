package user

import (
	"errors"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

const (
	// maxFilterIDs bounds the groups or events one filter names.
	maxFilterIDs = 1000
	// maxActiveDays bounds the "signed in lately" window.
	maxActiveDays = 365
)

// parsePeopleFilter reads and validates group, event, eventPart and active.
func parsePeopleFilter(ctx *gin.Context) (authUseCase.PeopleFilter, error) {
	var f authUseCase.PeopleFilter
	ids := func(name string) ([]uuid.UUID, error) {
		raw := ctx.QueryArray(name)
		if len(raw) > maxFilterIDs {
			return nil, errors.New(name + " has too many values")
		}
		out := make([]uuid.UUID, 0, len(raw))
		for _, v := range raw {
			id, err := uuid.FromString(v)
			if err != nil || id.IsNil() {
				return nil, errors.New(name + " must be an id")
			}
			out = append(out, id)
		}
		return out, nil
	}
	var err error
	if f.GroupIDs, err = ids("group"); err != nil {
		return f, err
	}
	if f.EventIDs, err = ids("event"); err != nil {
		return f, err
	}
	switch part := ctx.Query("eventPart"); part {
	case "":
		f.EventPart = authUseCase.PartParticipants
	case authUseCase.PartParticipants, authUseCase.PartStaff, authUseCase.PartEveryone:
		f.EventPart = part
	default:
		return f, errors.New("eventPart must be participants, staff or everyone")
	}
	if raw := ctx.Query("active"); raw != "" {
		days, err := strconv.Atoi(raw)
		if err != nil || days < 1 || days > maxActiveDays {
			return f, errors.New("active must be between 1 and 365")
		}
		f.ActiveDays = int32(days)
	}
	return f, nil
}
