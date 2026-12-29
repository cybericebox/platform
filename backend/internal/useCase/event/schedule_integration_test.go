package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func sentPart(p event.EventStageView) event.SchedulePartInput {
	id := p.ID
	// a form carries milliseconds, not microseconds: an untouched moment must not read as a change
	opens := p.OpensAt.Truncate(time.Millisecond)
	out := event.SchedulePartInput{ID: &id, Name: p.Name, OpensAt: opens, StartMode: p.StartMode}
	if p.ClosesAt != nil {
		closes := p.ClosesAt.Truncate(time.Millisecond)
		out.ClosesAt = &closes
	}
	return out
}

func partOf(t *testing.T, err error) (any, any) {
	t.Helper()
	coded, ok := err.(interface{ PublicContext() map[string]any })
	require.True(t, ok, "%v", err)
	return coded.PublicContext()["part"], coded.PublicContext()["field"]
}

// The whole schedule is saved at once: only what it ends up as is checked, and a refused save writes nothing.
func TestSaveEventScheduleWritesTheWholeListAtOnce(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	read := func() event.EventScheduleView {
		view, err := f.uc.GetEventSchedule(ctx, f.eventID)
		require.NoError(t, err)
		return view
	}
	view := read()
	start := view.Lifecycle.StartAt
	closing := start.Add(10 * time.Hour)
	save := func(withdraw *time.Time, parts ...event.SchedulePartInput) (event.EventScheduleView, error) {
		return f.uc.SaveEventSchedule(ctx, f.eventID, event.SaveScheduleInput{Version: view.Version, JoinPolicy: view.Lifecycle.JoinPolicy,
			PublishAt: view.Lifecycle.PublishAt.Truncate(time.Millisecond), WithdrawAt: withdraw, Parts: parts}, f.ownerID)
	}
	part := func(name string, from, to int) event.SchedulePartInput {
		p := event.SchedulePartInput{Name: name, OpensAt: start.Add(time.Duration(from) * time.Hour)}
		if to > 0 {
			closes := start.Add(time.Duration(to) * time.Hour)
			p.ClosesAt = &closes
		}
		return p
	}

	view, err = save(&closing, part("One", 1, 2), part("Two", 3, 4))
	require.NoError(t, err)
	require.Len(t, view.Parts, 2)
	require.True(t, view.Lifecycle.StartAt.Equal(view.Parts[0].OpensAt))

	// the parts swap their names and places, and the closing moves past them, in one save
	one, two := sentPart(view.Parts[0]), sentPart(view.Parts[1])
	one.Name, two.Name = "Two", "One"
	one.OpensAt, two.OpensAt = two.OpensAt.Add(20*time.Hour), one.OpensAt.Add(20*time.Hour)
	one.ClosesAt, two.ClosesAt = partEnd(one.OpensAt.Add(time.Hour)), partEnd(two.OpensAt.Add(time.Hour))
	later := start.Add(40 * time.Hour)
	stale := view.Version
	view, err = save(&later, one, two, part("Last", 30, 0))
	require.NoError(t, err)
	require.Len(t, view.Parts, 3)
	require.Equal(t, []string{"One", "Two", "Last"}, []string{view.Parts[0].Name, view.Parts[1].Name, view.Parts[2].Name})
	require.True(t, view.Lifecycle.FinishAt.Equal(later), "an open last part ends at closing")

	current := view.Version
	view.Version = stale
	_, err = save(&later, sentPart(view.Parts[0]))
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
	view.Version = current

	bad := sentPart(view.Parts[1])
	bad.OpensAt = view.Parts[0].OpensAt.Add(30 * time.Minute)
	_, err = save(&later, sentPart(view.Parts[0]), bad, sentPart(view.Parts[2]))
	require.ErrorIs(t, err, eventModel.ErrEventStageOverlap.Err())
	index, field := partOf(t, err)
	require.Equal(t, 1, index)
	require.Equal(t, "OpensAt", field)

	open := sentPart(view.Parts[0])
	open.ClosesAt = nil
	_, err = save(&later, open, sentPart(view.Parts[1]))
	require.ErrorIs(t, err, eventModel.ErrEventStageEndRequired.Err())
	index, field = partOf(t, err)
	require.Equal(t, 0, index)
	require.Equal(t, "ClosesAt", field)

	_, err = save(&later)
	require.ErrorIs(t, err, eventModel.ErrEventStageLast.Err())

	set := f.setOf(t, f.infraOne)
	_, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, &view.Parts[1].ID)
	require.NoError(t, err)
	view = read()
	_, err = save(&later, sentPart(view.Parts[0]))
	require.ErrorIs(t, err, eventModel.ErrEventStageNotDeletable.Err())
	require.Len(t, read().Parts, 3, "a refused save writes nothing")

	// an untouched list is accepted and changes nothing in the parts
	before := read()
	view = before
	view, err = save(&later, sentPart(before.Parts[0]), sentPart(before.Parts[1]), sentPart(before.Parts[2]))
	require.NoError(t, err)
	for i := range view.Parts {
		require.True(t, view.Parts[i].OpensAt.Equal(before.Parts[i].OpensAt))
	}

	view, err = save(&later, sentPart(view.Parts[1]))
	require.NoError(t, err)
	require.Len(t, view.Parts, 1)
	require.NotEqual(t, uuid.Nil, view.Parts[0].ID)
}

// Parts that touch, the last one without an end, is what the page itself offers. Every move that ends in a valid
// schedule saves in one press.
func TestSaveEventScheduleMovesAdjacentParts(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	view, err := f.uc.GetEventSchedule(ctx, f.eventID)
	require.NoError(t, err)
	start := view.Lifecycle.StartAt
	at := func(hours int) time.Time {
		return start.Add(time.Duration(hours) * time.Hour).Truncate(time.Millisecond)
	}
	save := func(parts ...event.SchedulePartInput) error {
		saved, err := f.uc.SaveEventSchedule(ctx, f.eventID, event.SaveScheduleInput{Version: view.Version, JoinPolicy: view.Lifecycle.JoinPolicy,
			PublishAt: view.Lifecycle.PublishAt.Truncate(time.Millisecond), Parts: parts}, f.ownerID)
		if err == nil {
			view = saved
		}
		return err
	}
	// borders are the hours where each part opens, then where the last one closes (0 = it has no end)
	want := func(names []string, borders ...int) {
		t.Helper()
		require.Len(t, view.Parts, len(names))
		for i, part := range view.Parts {
			require.Equal(t, names[i], part.Name)
			require.True(t, part.OpensAt.Truncate(time.Millisecond).Equal(at(borders[i])), "part %d opens at %s", i, part.OpensAt)
			if end := borders[i+1]; end == 0 {
				require.Nil(t, part.ClosesAt)
			} else {
				require.True(t, part.ClosesAt.Truncate(time.Millisecond).Equal(at(end)), "part %d closes at %s", i, part.ClosesAt)
			}
		}
	}
	parts := func() []event.SchedulePartInput {
		out := make([]event.SchedulePartInput, len(view.Parts))
		for i, part := range view.Parts {
			out[i] = sentPart(part)
		}
		return out
	}
	move := func(p *event.SchedulePartInput, from, to int) {
		p.OpensAt, p.ClosesAt = at(from), nil
		if to > 0 {
			p.ClosesAt = partEnd(at(to))
		}
	}
	part := func(name string, from, to int) event.SchedulePartInput {
		p := event.SchedulePartInput{Name: name}
		move(&p, from, to)
		return p
	}

	require.NoError(t, save(part("One", 1, 3), part("Two", 3, 0)))
	want([]string{"One", "Two"}, 1, 3, 0)

	next := parts()
	next[0].Name = "First"
	require.NoError(t, save(next...), "a changed first part beside an open last one")
	want([]string{"First", "Two"}, 1, 3, 0)

	next = parts()
	move(&next[0], 2, 4)
	move(&next[1], 4, 0)
	require.NoError(t, save(next...), "both shifted later")
	want([]string{"First", "Two"}, 2, 4, 0)

	move(&next[0], 1, 3)
	move(&next[1], 3, 0)
	next[0].ID, next[1].ID = &view.Parts[0].ID, &view.Parts[1].ID
	require.NoError(t, save(next...), "both shifted earlier")
	want([]string{"First", "Two"}, 1, 3, 0)

	next = parts()
	move(&next[0], 1, 5)
	move(&next[1], 5, 0)
	require.NoError(t, save(next...), "the border later: the first longer, the second later")
	want([]string{"First", "Two"}, 1, 5, 0)

	next = parts()
	move(&next[0], 1, 2)
	move(&next[1], 2, 0)
	require.NoError(t, save(next...), "the border earlier")
	want([]string{"First", "Two"}, 1, 2, 0)

	next = parts()
	move(&next[1], 2, 6)
	require.NoError(t, save(next[0], next[1], part("Three", 6, 8), part("Four", 8, 0)), "two more, each where the one before ends")
	want([]string{"First", "Two", "Three", "Four"}, 1, 2, 6, 8, 0)

	next = parts()
	move(&next[0], 1, 3)
	move(&next[1], 3, 7)
	move(&next[2], 7, 8)
	require.NoError(t, save(next...), "the middle borders moved, the open last one untouched")
	want([]string{"First", "Two", "Three", "Four"}, 1, 3, 7, 8, 0)

	next = parts()
	move(&next[1], 3, 8)
	require.NoError(t, save(next[0], next[1], next[3]), "one deleted, the one before stretched over it")
	want([]string{"First", "Two", "Four"}, 1, 3, 8, 0)

	bad := parts()
	move(&bad[0], 1, 4)
	err = save(bad...)
	require.ErrorIs(t, err, eventModel.ErrEventStageOverlap.Err(), "a real overlap is still refused")
	index, field := partOf(t, err)
	require.Equal(t, 1, index)
	require.Equal(t, "OpensAt", field)

	next = parts()
	move(&next[0], 1, 8)
	require.NoError(t, save(next[0], next[2]))
	want([]string{"First", "Four"}, 1, 8, 0)

	next = parts()
	move(&next[0], 1, 0)
	require.NoError(t, save(next[0]), "the last one deleted, the first runs on")
	want([]string{"First"}, 1, 0)
}
