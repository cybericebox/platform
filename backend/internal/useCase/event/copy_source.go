package event

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
)

// copySourceRights show what a copy of an event carries: its card, settings and schedule, pages and landing, modules
// and organisers. An event is copied by its own people only: who holds all of them through a role at that event, and
// full access. A role on everything is not enough. Anybody else is told the event is not there.
var copySourceRights = []rights.Right{rights.EventSee, rights.EventOpen, rights.EventSettingsView, rights.EventPagesView,
	rights.EventTasksView, rights.EventStaffView}

// mayCopyEvent reports whether the person may copy the event.
func mayCopyEvent(ctx context.Context, eventID, by uuid.UUID) (bool, error) {
	ids, all, err := copySources(ctx, by)
	if err != nil {
		return false, err
	}
	return all || slices.Contains(ids, eventID), nil
}

// copySources are the events the person may copy: every event (all), or the listed ones.
func copySources(ctx context.Context, by uuid.UUID) (ids []uuid.UUID, all bool, err error) {
	checker, ok := rights.From(ctx)
	if !ok || by == uuid.Nil {
		return []uuid.UUID{}, false, nil
	}
	if ids, all, err = checker.Appointed(ctx, by, copySourceRights); err != nil {
		return nil, false, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
	}
	return ids, all, nil
}
