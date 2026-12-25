package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *standFixture) setIDs(t *testing.T) []uuid.UUID {
	t.Helper()
	rows, err := f.db.Pool.Query(context.Background(), `SELECT id FROM event_exercises WHERE event_id = $1 ORDER BY created_at, id`, f.eventID)
	require.NoError(t, err)
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		require.NoError(t, rows.Scan(&id))
		ids = append(ids, id)
	}
	require.NoError(t, rows.Err())
	return ids
}

func (f *standFixture) view(t *testing.T, id uuid.UUID) event.EventExerciseView {
	t.Helper()
	list, err := f.uc.ListEventExercises(context.Background(), f.eventID)
	require.NoError(t, err)
	for _, v := range list {
		if v.ID == id {
			return v
		}
	}
	t.Fatalf("set %s is not in the list", id)
	return event.EventExerciseView{}
}

func TestPlacement_DefaultsKeepTheOldBehaviour(t *testing.T) {
	f := newStandFixture(t)
	for _, id := range f.setIDs(t) {
		v := f.view(t, id)
		require.Equal(t, int32(0), v.SortOrder)
		require.Equal(t, eventExerciseModel.OpenWithPart, v.OpenMode)
		require.Nil(t, v.OpenAt)
		require.Nil(t, v.CloseAt)
		require.Empty(t, v.After)
	}
}

func TestPlacement_StoresTheOrderTheOpeningAndTheBigTasksItComesAfter(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	sets := f.setIDs(t)
	first, second := sets[0], sets[1]
	opens := time.Now().Add(time.Hour).Truncate(time.Microsecond)
	closes := opens.Add(2 * time.Hour)

	got, err := f.uc.SetEventExercisePlacement(ctx, f.eventID, second, event.SetEventExercisePlacementInput{
		SortOrder: 2, OpenMode: eventExerciseModel.OpenAtTime, OpenAt: &opens, CloseAt: &closes, After: []uuid.UUID{first},
	})
	require.NoError(t, err)
	require.Equal(t, int32(2), got.SortOrder)
	require.Equal(t, eventExerciseModel.OpenAtTime, got.OpenMode)
	require.Equal(t, []uuid.UUID{first}, got.After)
	listed := f.view(t, second)
	require.Equal(t, int32(2), listed.SortOrder)
	require.True(t, opens.Equal(*listed.OpenAt) && closes.Equal(*listed.CloseAt))
	require.Equal(t, []uuid.UUID{first}, listed.After)
	require.Empty(t, f.view(t, first).After, "the other big task is untouched")

	// The whole place is replaced: no list means it comes after nothing, the button needs no time.
	got, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, second, event.SetEventExercisePlacementInput{OpenMode: eventExerciseModel.OpenByButton})
	require.NoError(t, err)
	require.Empty(t, got.After)
	require.Nil(t, got.OpenAt)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_exercise_after WHERE event_exercise_id = $1`, second))
}

func TestPlacement_RefusesWhatCannotBe(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	sets := f.setIDs(t)
	first, second := sets[0], sets[1]
	set := func(id uuid.UUID, in event.SetEventExercisePlacementInput) error {
		_, err := f.uc.SetEventExercisePlacement(ctx, f.eventID, id, in)
		return err
	}
	when := time.Now().Add(time.Hour)

	require.ErrorIs(t, set(first, event.SetEventExercisePlacementInput{OpenMode: eventExerciseModel.OpenAtTime}), eventExerciseModel.ErrEventExercisePlacementInvalid.Err())
	require.ErrorIs(t, set(first, event.SetEventExercisePlacementInput{OpenMode: eventExerciseModel.OpenByButton, OpenAt: &when}), eventExerciseModel.ErrEventExercisePlacementInvalid.Err())
	require.ErrorIs(t, set(first, event.SetEventExercisePlacementInput{After: []uuid.UUID{first}}), eventExerciseModel.ErrEventExerciseAfterInvalid.Err())
	require.ErrorIs(t, set(first, event.SetEventExercisePlacementInput{After: []uuid.UUID{uuid.Must(uuid.NewV7())}}), eventExerciseModel.ErrEventExerciseAfterInvalid.Err(), "a set that is not in the event")
	require.ErrorIs(t, set(uuid.Must(uuid.NewV7()), event.SetEventExercisePlacementInput{}), eventExerciseModel.ErrEventExerciseNotFound.Err())

	// second comes after first; first after second would make them wait for each other.
	require.NoError(t, set(second, event.SetEventExercisePlacementInput{After: []uuid.UUID{first}}))
	err := set(first, event.SetEventExercisePlacementInput{After: []uuid.UUID{second}})
	require.True(t, errors.Is(err, eventExerciseModel.ErrEventExerciseAfterCycle.Err()), "got %v", err)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_exercise_after WHERE event_exercise_id = $1`, first), "a refused change stores nothing")

	// A set that left the event cannot be waited for.
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET status = 2, detached_at = now() WHERE id = $1`, second)
	require.NoError(t, err)
	require.ErrorIs(t, set(first, event.SetEventExercisePlacementInput{After: []uuid.UUID{second}}), eventExerciseModel.ErrEventExerciseAfterInvalid.Err())
	require.ErrorIs(t, set(second, event.SetEventExercisePlacementInput{}), eventExerciseModel.ErrEventExerciseNotActive.Err())
}

func TestPlacement_TheDatabaseKeepsASetFromWaitingForAnotherEventsSet(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	other := newStandFixture(t)
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id) VALUES ($1, $2, $3)`, f.eventID, f.setIDs(t)[0], f.setIDs(t)[1])
	require.NoError(t, err)
	_, err = other.db.Pool.Exec(ctx, `INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id) VALUES ($1, $2, $2)`, other.eventID, other.setIDs(t)[0])
	require.Error(t, err, "a set cannot come after itself")
}

func TestPlacement_AnEventCopyKeepsTheOrderTheOpeningAndTheLinks(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	sets := f.setIDs(t)
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	opens := time.Now().Add(3 * time.Hour).Truncate(time.Microsecond)
	closes := opens.Add(time.Hour)
	_, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, sets[0], event.SetEventExercisePlacementInput{SortOrder: 1})
	require.NoError(t, err)
	_, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, sets[1], event.SetEventExercisePlacementInput{
		SortOrder: 2, OpenMode: eventExerciseModel.OpenAtTime, OpenAt: &opens, CloseAt: &closes, After: []uuid.UUID{sets[0]},
	})
	require.NoError(t, err)

	admin := uuid.Must(uuid.NewV7())
	_, err = userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@placement.test", time.Now()))
	require.NoError(t, err)
	mustUseEveryModule(t, f.db, admin)
	mustOrganise(t, f, admin)
	ctx = asAdministrator(t, f, ctx, admin)
	infra := true
	view, err := f.uc.CreateEvent(ctx, event.CreateEventInput{Tag: "placement-copy", Name: "Placement copy", AvailableFrom: time.Now(), CreatedBy: admin, InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
	require.NoError(t, err)

	require.Equal(t, 2, f.count(t, `SELECT count(*) FROM event_exercises WHERE event_id = $1`, view.ID))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_exercises WHERE event_id = $1 AND sort_order = 1 AND open_mode = 0 AND open_at IS NULL`, view.ID))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_exercises c
		JOIN event_exercises s ON s.event_id = $2 AND s.sort_order = 2
		JOIN events ce ON ce.id = c.event_id JOIN events se ON se.id = s.event_id
		WHERE c.event_id = $1 AND c.sort_order = 2 AND c.open_mode = 1
		  AND c.open_at - s.open_at = ce.available_from - se.available_from
		  AND c.close_at - s.close_at = ce.available_from - se.available_from`, view.ID, f.eventID), "the times move with the schedule")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_exercise_after a
		JOIN event_exercises later ON later.id = a.event_exercise_id AND later.sort_order = 2
		JOIN event_exercises earlier ON earlier.id = a.after_id AND earlier.sort_order = 1
		WHERE a.event_id = $1`, view.ID), "the copied big task comes after the copy of the other one, not the source's")
}

func TestPlacement_OpenedAtBelongsToTheButtonAndAnEventCopyNeverCarriesIt(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	sets := f.setIDs(t)
	first := sets[0]
	_, err := f.uc.SetEventExercisePlacement(ctx, f.eventID, first, event.SetEventExercisePlacementInput{OpenMode: eventExerciseModel.OpenByButton})
	require.NoError(t, err)

	// The press is written by another part of the platform; here it is the column.
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET opened_at = now() - interval '1 minute' WHERE id = $1`, first)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET opened_at = now() WHERE id = $1`, sets[1])
	require.Error(t, err, "only the mode by the button may have a press")

	// The press stays while the mode stays; it is gone with the mode.
	_, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, first, event.SetEventExercisePlacementInput{SortOrder: 5, OpenMode: eventExerciseModel.OpenByButton})
	require.NoError(t, err)
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_exercises WHERE id = $1 AND opened_at IS NOT NULL`, first))

	_, err = f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	admin := uuid.Must(uuid.NewV7())
	_, err = userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@opened.test", time.Now()))
	require.NoError(t, err)
	mustUseEveryModule(t, f.db, admin)
	mustOrganise(t, f, admin)
	ctx = asAdministrator(t, f, ctx, admin)
	infra := true
	view, err := f.uc.CreateEvent(ctx, event.CreateEventInput{Tag: "opened-copy", Name: "Opened copy", AvailableFrom: time.Now(), CreatedBy: admin, InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
	require.NoError(t, err)
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_exercises WHERE event_id = $1 AND open_mode = 2`, view.ID), "the mode is copied")
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_exercises WHERE event_id = $1 AND opened_at IS NOT NULL`, view.ID), "the press is not")

	_, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, first, event.SetEventExercisePlacementInput{OpenMode: eventExerciseModel.OpenWithPart})
	require.NoError(t, err)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_exercises WHERE id = $1 AND opened_at IS NOT NULL`, first), "another mode drops the press")
}
