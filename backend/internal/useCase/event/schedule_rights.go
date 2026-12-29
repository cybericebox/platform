package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// The parts of an event are edited with the right to its tasks, and they also are its time: the event starts when the
// first one opens and ends when the last one closes. Whatever changes a time asks for the right of the schedule, and
// whatever starts, closes or extends a running event for the right to run it, wherever the change comes from.

// eventRights is what the caller of a request holds on one event, read once. A change reads it before its transaction
// begins, so no check takes a second connection while one is held.
type eventRights struct {
	eventID uuid.UUID
	held    rights.Set
}

type eventRightsKey struct{}

// withEventRights reads the rights of the caller on the event and puts them on the context. A context that carries
// neither a person nor the rights of a request is the platform's own work (a job, the seeding of test data): every
// request carries both, and it is left as it is.
func withEventRights(ctx context.Context, eventID uuid.UUID) (context.Context, error) {
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx)
	checker, checked := rights.From(ctx)
	if !checked && !signedIn {
		return ctx, nil
	}
	read := eventRights{eventID: eventID, held: rights.Set{}}
	// A person without a checker, or a checker without a person, holds nothing.
	if checked && signedIn && claims.UserID != uuid.Nil {
		access, failure := checker.Access(ctx, claims.UserID, rights.Event(eventID))
		if failure != nil {
			return ctx, model.ErrPlatform.WithError(failure).WithMessage("Failed to check the right to change the event").Err()
		}
		read.held = access.Active
	}
	return context.WithValue(ctx, eventRightsKey{}, read), nil
}

// requireEventRight refuses a person who does not hold the right on the event.
func requireEventRight(ctx context.Context, eventID uuid.UUID, right rights.Right) error {
	read, ok := ctx.Value(eventRightsKey{}).(eventRights)
	if !ok || read.eventID != eventID {
		var failure error
		if ctx, failure = withEventRights(ctx, eventID); failure != nil {
			return failure
		}
		if read, ok = ctx.Value(eventRightsKey{}).(eventRights); !ok {
			return nil
		}
	}
	if !read.held.Has(right) {
		return appErr.ErrForbidden.Err()
	}
	return nil
}

// sameTimes says two states of a part open and close at the same moments and start the same way.
func sameTimes(a, b eventModel.Stage) bool {
	return a.OpensAt.Equal(b.OpensAt) && sameInstantPointer(a.ClosesAt, b.ClosesAt) && a.StartMode == b.StartMode && a.CountdownSeconds == b.CountdownSeconds
}

// sameSetting says two states of a part are the same in everything that is not its time.
func sameSetting(a, b eventModel.Stage) bool {
	return a.Name == b.Name && a.RatingWeight == b.RatingWeight && a.KeepReadable == b.KeepReadable && sameMinutes(a.LabRetentionMinutes, b.LabRetentionMinutes)
}

// plainFirstPart says a part is only the start and the end of an event that has no parts yet: the schedule itself.
func plainFirstPart(p eventModel.Stage) bool {
	return p.Name == "" && p.RatingWeight == eventModel.DefaultRatingWeight && p.KeepReadable && p.LabRetentionMinutes == nil
}

// requireScheduleRights are the rights one save of the schedule needs: its own for every time it changes, and those of
// the parts for what it adds, takes away or renames.
func requireScheduleRights(ctx context.Context, eventID uuid.UUID, plan schedulePlan) error {
	needed := []rights.Right{rights.EventSettingsEdit}
	firstSave := len(plan.before) == 0 && len(plan.created) == 1 && plainFirstPart(plan.created[0])
	if len(plan.created) > 0 && !firstSave {
		needed = append(needed, rights.EventTasksEdit)
	}
	for _, part := range plan.changed {
		if !sameSetting(plan.before[part.ID], part) {
			needed = append(needed, rights.EventTasksEdit)
			break
		}
	}
	if len(plan.deleted) > 0 {
		needed = append(needed, rights.EventTasksRemove)
	}
	for _, right := range needed {
		if failure := requireEventRight(ctx, eventID, right); failure != nil {
			return failure
		}
	}
	return nil
}
