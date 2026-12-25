package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
)

// The stream of the run wakes a participant for what the participant can see: an autosave of the settings of the event moves the
// revision of the organizers and nothing of the participants'; a change of the start, of a part, of who takes part in it or of
// a big task moves both.
func TestRunRevisionOfParticipantsIgnoresTheSettingsOfTheEvent(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	repo := eventRepo.New(f.db.Queries)
	read := func() (staff, participants string) {
		var err error
		staff, _, err = repo.RunRevision(ctx, f.eventID)
		require.NoError(t, err)
		participants, _, err = repo.RunRevisionForParticipants(ctx, f.eventID)
		require.NoError(t, err)
		return staff, participants
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	staff0, part0 := read()

	// an autosave: the event row is written, its settings are the organizer's own
	exec(`UPDATE events SET updated_at = now() + interval '1 second', ready_by = now() + interval '1 hour' WHERE id = $1`, f.eventID)
	staff1, part1 := read()
	require.NotEqual(t, staff0, staff1, "the organizers' screens see the event row")
	require.Equal(t, part0, part1, "a participant is not woken for it")

	// what a participant sees: the start
	exec(`UPDATE events SET start_at = start_at + interval '1 minute' WHERE id = $1`, f.eventID)
	_, part2 := read()
	require.NotEqual(t, part1, part2)

	// a part, who takes part in it, a big task opened by the button
	stage := uuid.Must(uuid.NewV7())
	now := time.Now()
	exec(`INSERT INTO event_stages(id,event_id,name,opens_at,closes_at,created_at,updated_at) VALUES($1,$2,'Part',$3,$4,$5,$5)`, stage, f.eventID, now.Add(24*time.Hour), now.Add(25*time.Hour), now)
	_, part3 := read()
	require.NotEqual(t, part2, part3)
	exec(`INSERT INTO event_stage_teams(stage_id,event_id,team_id,added_at) VALUES($1,$2,$3,now())`, stage, f.eventID, f.blueID)
	_, part4 := read()
	require.NotEqual(t, part3, part4)
	exec(`UPDATE event_exercises SET open_mode = 2, opened_at = now() WHERE event_id = $1`, f.eventID)
	_, part5 := read()
	require.NotEqual(t, part4, part5)
	// a settings-only change of a part (its weight in the rating) is not something a participant sees
	exec(`UPDATE event_stages SET rating_weight = 5, updated_at = now() WHERE id = $1`, stage)
	_, part6 := read()
	require.Equal(t, part5, part6)
}
