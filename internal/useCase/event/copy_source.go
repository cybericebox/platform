package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/model"
)

// copySourceRights show what a copy of an event carries: its card, settings and schedule, pages and landing, modules
// and organisers. Who does not hold all of them on an event may not copy it, and is told it is not there.
var copySourceRights = []rights.Right{rights.EventSee, rights.EventOpen, rights.EventSettingsView, rights.EventPagesView,
	rights.EventTasksView, rights.EventStaffView}

// mayCopyEvent reports whether the person may copy the event.
func mayCopyEvent(ctx context.Context, eventID, by uuid.UUID) (bool, error) {
	for _, right := range copySourceRights {
		held, err := rights.Can(ctx, by, right, rights.Event(eventID))
		if err != nil || !held {
			return false, err
		}
	}
	return true, nil
}

// copySources are the events the person may copy: every event (all), or the listed ones.
func copySources(ctx context.Context, by uuid.UUID) (ids []uuid.UUID, all bool, err error) {
	checker, ok := rights.From(ctx)
	if !ok || by == uuid.Nil {
		return []uuid.UUID{}, false, nil
	}
	held := map[uuid.UUID]int{}
	narrowed := 0
	for _, right := range copySourceRights {
		scopes, err := checker.Scopes(ctx, by, right)
		if err != nil {
			return nil, false, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
		}
		if scopes.All {
			continue
		}
		narrowed++
		for _, id := range scopes.Events {
			held[id]++
		}
	}
	if narrowed == 0 {
		return nil, true, nil
	}
	ids = []uuid.UUID{}
	for id, count := range held {
		if count == narrowed {
			ids = append(ids, id)
		}
	}
	return ids, false, nil
}
