package event_test

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// setSchedule saves a schedule the way the time tab does: the first save brings the first part with it, later ones write
// the closing and move the start of the first part and the end of the last one, in the order that keeps every step valid.
func (f *standFixture) setSchedule(ctx context.Context, was event.EventLifecycleView, startAt time.Time, finishAt, withdrawAt *time.Time) (event.EventLifecycleView, error) {
	in := event.UpdateLifecycleInput{JoinPolicy: was.JoinPolicy, PublishAt: was.PublishAt, WithdrawAt: withdrawAt}
	parts, err := f.uc.ListEventStages(ctx, f.eventID)
	if err != nil {
		return event.EventLifecycleView{}, err
	}
	if len(parts) == 0 {
		in.FirstPart = &event.FirstPartInput{OpensAt: startAt, ClosesAt: finishAt}
		return f.uc.UpdateEventLifecycle(ctx, f.eventID, in, f.ownerID)
	}
	first, last := parts[0], parts[len(parts)-1]
	move := func() error {
		if !first.OpensAt.Equal(startAt.Truncate(time.Microsecond)) {
			if _, err := f.uc.UpdateEventStage(ctx, f.eventID, first.ID, event.UpdateStageInput{OpensAt: &startAt}); err != nil {
				return err
			}
		}
		same := last.ClosesAt == nil && finishAt == nil || last.ClosesAt != nil && finishAt != nil && last.ClosesAt.Equal(finishAt.Truncate(time.Microsecond))
		if same {
			return nil
		}
		_, err := f.uc.UpdateEventStage(ctx, f.eventID, last.ID, event.UpdateStageInput{ClosesAt: finishAt, NoEnd: finishAt == nil})
		return err
	}
	earlier := finishAt != nil && (last.ClosesAt == nil || finishAt.Before(*last.ClosesAt))
	if earlier {
		if err = move(); err != nil {
			return event.EventLifecycleView{}, err
		}
		return f.uc.UpdateEventLifecycle(ctx, f.eventID, in, f.ownerID)
	}
	if _, err = f.uc.UpdateEventLifecycle(ctx, f.eventID, in, f.ownerID); err != nil {
		return event.EventLifecycleView{}, err
	}
	if err = move(); err != nil {
		return event.EventLifecycleView{}, err
	}
	return f.uc.GetEventLifecycle(ctx, f.eventID)
}
