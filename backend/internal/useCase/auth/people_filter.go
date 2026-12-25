package auth

import (
	"context"
	"errors"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// PeopleFilter narrows the user list by access group, event and last sign-in.
type PeopleFilter = userRepo.PeopleFilter

// The parts of an event a PeopleFilter takes.
const (
	PartParticipants = "participants"
	PartStaff        = "staff"
	PartEveryone     = "everyone"
)

// checkPeopleFilter lets a filter name only what the caller may see already:
// groups for whoever manages groups, an event for whoever sees that event. The
// named groups and events have to exist, a group not archived.
func (u *AuthUseCase) checkPeopleFilter(ctx context.Context, f PeopleFilter) error {
	if len(f.GroupIDs) == 0 && len(f.EventIDs) == 0 {
		return nil
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return appErr.ErrForbidden.Err()
	}
	checker, ok := rights.From(ctx)
	if !ok {
		return appErr.ErrForbidden.Err()
	}
	// may answers as the routes of the groups and events do: a right that sleeps
	// for the lack of a second factor says so.
	may := func(right rights.Right, on rights.Object) error {
		held, err := checker.Check(ctx, claims.UserID, right, on)
		switch {
		case errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()):
			return err
		case err != nil:
			return model.ErrPlatform.WithError(err).WithMessage("Failed to check the right of a filter").Err()
		case !held:
			return appErr.ErrForbidden.Err()
		}
		return nil
	}
	if len(f.GroupIDs) > 0 {
		if err := may(rights.GroupsManage, rights.All()); err != nil {
			return err
		}
	}
	for _, id := range f.EventIDs {
		if err := may(rights.EventSee, rights.Event(id)); err != nil {
			return err
		}
	}
	events, groups, err := u.users.Choosable(ctx, f.EventIDs, f.GroupIDs)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check the values of a filter").Err()
	}
	if events != distinct(f.EventIDs) {
		return appErr.ErrInvalidData.WithMessage("Unknown event").Err()
	}
	if groups != distinct(f.GroupIDs) {
		return appErr.ErrInvalidData.WithMessage("Unknown or archived group").Err()
	}
	return nil
}

func distinct(ids []uuid.UUID) int {
	sorted := slices.Clone(ids)
	slices.SortFunc(sorted, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return len(slices.Compact(sorted))
}
