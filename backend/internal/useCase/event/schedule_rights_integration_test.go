package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// withRole is the context of a request of a person who holds one role on the fixture's event.
func (f *standFixture) withRole(t *testing.T, role string) context.Context {
	t.Helper()
	ctx := context.Background()
	person := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(person, role+"@rights.test", time.Now()))
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, person)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, $3)`, f.eventID, person, role)
	require.NoError(t, err)
	return asPerson(f, rbac.ContextWithCurrentUserSession(ctx, rbac.Claims{UserID: person}))
}

// The right to the tasks of an event never moves the event, and the right of its schedule never changes its parts.
func TestEventTimeAsksForTheRightOfTheSchedule(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	author, content, manager := f.withRole(t, "event_task_author"), f.withRole(t, "event_content"), f.withRole(t, "event_manager")

	view, err := f.uc.GetEventSchedule(ctx, f.eventID)
	require.NoError(t, err)
	start := view.Lifecycle.StartAt
	closing := start.Add(100 * time.Hour)
	save := func(as context.Context, parts ...event.SchedulePartInput) error {
		current, err := f.uc.GetEventSchedule(ctx, f.eventID)
		require.NoError(t, err)
		_, err = f.uc.SaveEventSchedule(as, f.eventID, event.SaveScheduleInput{Version: current.Version, JoinPolicy: current.Lifecycle.JoinPolicy,
			PublishAt: current.Lifecycle.PublishAt, WithdrawAt: &closing, Parts: parts}, f.ownerID)
		return err
	}
	stored := func() []event.EventStageView {
		parts, err := f.uc.ListEventStages(ctx, f.eventID)
		require.NoError(t, err)
		return parts
	}
	forbidden := appErr.ErrForbidden.Err()

	// the first save is the schedule itself; the tasks right alone saves no schedule
	first := event.SchedulePartInput{OpensAt: start.Add(time.Hour), ClosesAt: partEnd(start.Add(2 * time.Hour))}
	require.ErrorIs(t, save(author, first), forbidden)
	require.NoError(t, save(content, first))
	one := stored()[0]

	// the schedule right moves times and nothing else
	moved := sentPart(one)
	moved.ClosesAt = partEnd(start.Add(3 * time.Hour))
	require.NoError(t, save(content, moved))
	renamed := sentPart(stored()[0])
	renamed.Name = "Final"
	require.ErrorIs(t, save(content, renamed), forbidden)
	require.ErrorIs(t, save(content, sentPart(stored()[0]), event.SchedulePartInput{OpensAt: start.Add(10 * time.Hour), ClosesAt: partEnd(start.Add(11 * time.Hour))}), forbidden)
	require.NoError(t, save(manager, sentPart(stored()[0]), event.SchedulePartInput{OpensAt: start.Add(10 * time.Hour), ClosesAt: partEnd(start.Add(11 * time.Hour))},
		event.SchedulePartInput{OpensAt: start.Add(20 * time.Hour), ClosesAt: partEnd(start.Add(21 * time.Hour))}))
	require.ErrorIs(t, save(content, sentPart(stored()[0]), sentPart(stored()[1])), forbidden, "deleting a part is not the schedule right")

	// the tasks right edits parts as long as no time changes
	parts := stored()
	_, err = f.uc.UpdateEventStage(author, f.eventID, parts[1].ID, event.UpdateStageInput{Name: ptr("Middle")})
	require.NoError(t, err)
	later := parts[1].ClosesAt.Add(time.Minute)
	button := stored()[1].StartMode + 1
	for name, change := range map[string]event.UpdateStageInput{"end": {ClosesAt: &later}, "start": {OpensAt: ptr(parts[1].OpensAt.Add(time.Minute))}, "start mode": {StartMode: &button}, "countdown": {CountdownSeconds: ptr(42)}} {
		_, err = f.uc.UpdateEventStage(author, f.eventID, parts[1].ID, change)
		require.ErrorIs(t, err, forbidden, name)
	}
	_, err = f.uc.UpdateEventStage(manager, f.eventID, parts[1].ID, event.UpdateStageInput{ClosesAt: &later})
	require.NoError(t, err)

	// a part that would move the start or the end of the event
	_, err = f.uc.CreateEventStage(author, f.eventID, event.CreateStageInput{OpensAt: start.Add(30 * time.Hour), ClosesAt: partEnd(start.Add(31 * time.Hour))})
	require.ErrorIs(t, err, forbidden, "a new last part moves the end")
	require.ErrorIs(t, f.uc.DeleteEventStage(author, f.eventID, parts[2].ID), forbidden, "deleting the last part moves the end")
	require.ErrorIs(t, f.uc.DeleteEventStage(author, f.eventID, parts[0].ID), forbidden, "deleting the first part moves the start")
	require.Len(t, stored(), 3, "a refused change writes nothing")
	// one between them changes no time of the event, as before
	between, err := f.uc.CreateEventStage(author, f.eventID, event.CreateStageInput{OpensAt: start.Add(15 * time.Hour), ClosesAt: partEnd(start.Add(16 * time.Hour))})
	require.NoError(t, err)
	require.NoError(t, f.uc.DeleteEventStage(author, f.eventID, between.ID))

	// starting, closing and extending are the right to run the event
	for name, as := range map[string]context.Context{"author": author, "content": content} {
		_, err = f.uc.PressRun(as, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
		require.ErrorIs(t, err, forbidden, name)
		_, err = f.uc.CancelRun(as, f.eventID, event.RunPartInput{}, f.ownerID)
		require.ErrorIs(t, err, forbidden, name)
		_, err = f.uc.ExtendRun(as, f.eventID, event.RunExtendInput{Minutes: 5}, f.ownerID)
		require.ErrorIs(t, err, forbidden, name)
		_, err = f.uc.FinishRun(as, f.eventID, f.ownerID)
		require.ErrorIs(t, err, forbidden, name)
	}
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET opens_at = now() - interval '1 minute', closes_at = now() + interval '1 hour' WHERE id = $1`, parts[0].ID)
	require.NoError(t, err)
	_, err = f.uc.UpdateEventStage(author, f.eventID, parts[0].ID, event.UpdateStageInput{CloseNow: true})
	require.ErrorIs(t, err, forbidden, "close now")
	_, err = f.uc.UpdateEventStage(manager, f.eventID, parts[0].ID, event.UpdateStageInput{CloseNow: true})
	require.NoError(t, err)
}

// The older schedule request names a first part only with the right to the tasks.
func TestEventLifecycleFirstPartRights(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	require.NoError(t, err)
	in := event.UpdateLifecycleInput{JoinPolicy: e.JoinPolicy, PublishAt: e.PublishAt, FirstPart: &event.FirstPartInput{Name: "Final", OpensAt: e.StartAt}}
	_, err = f.uc.UpdateEventLifecycle(f.withRole(t, "event_task_author"), f.eventID, in, f.ownerID)
	require.ErrorIs(t, err, appErr.ErrForbidden.Err())
	content := f.withRole(t, "event_content")
	_, err = f.uc.UpdateEventLifecycle(content, f.eventID, in, f.ownerID)
	require.ErrorIs(t, err, appErr.ErrForbidden.Err())
	in.FirstPart.Name = ""
	_, err = f.uc.UpdateEventLifecycle(content, f.eventID, in, f.ownerID)
	require.NoError(t, err)
}
