package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/userRepo"
	eventExerciseModel "github.com/cybericebox/backend/internal/model/eventExercise"
	userModel "github.com/cybericebox/backend/internal/model/user"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// An event created as a copy gets the settings, pages, managers, schedule and task sets of the source (unpublished,
// with order, points and prerequisites), and nothing about people, teams, stands or results.
func TestCreateEventAsACopyBringsTheContentAndNoPeople(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	set := f.attachSharedSet(t)
	f.pass(t)
	_, err := f.db.Pool.Exec(
		ctx,
		`UPDATE events SET available_from = publish_at - interval '1 hour', landing_document = '{"blocks":[1]}'::jsonb WHERE id = $1`,
		f.eventID,
	)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(
		ctx,
		`UPDATE event_configs SET max_team_size = 3, solves_visibility = 'count', show_own_points = false, results_detail = 'totals', team_detail = 'minimal' WHERE event_id = $1`,
		f.eventID,
	)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(
		ctx,
		`INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at)
		VALUES (gen_random_uuid(), $1, 'rules', 'Rules', '{"blocks":[]}'::jsonb, 0, 0, 0, now(), now())`,
		f.eventID,
	)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(
		ctx,
		`UPDATE event_challenges SET points = 250 WHERE id = $1`,
		set.challenges[0],
	)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(
		ctx,
		`INSERT INTO event_challenge_prerequisites (challenge_id, prerequisite_challenge_id) VALUES ($1, $2)`,
		set.challenges[1],
		set.challenges[0],
	)
	require.NoError(t, err)
	helper, err := userRepo.New(f.db.Queries).
		Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "helper@copy.test", time.Now()))
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(
		ctx,
		`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_moderator', now())`,
		f.eventID,
		helper.ID,
	)
	require.NoError(t, err)
	published := f.count(
		t,
		`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1 AND ec.published`,
		f.eventID,
	)
	require.NotZero(t, published, "the source has published tasks")

	admin := uuid.Must(uuid.NewV7())
	_, err = userRepo.New(f.db.Queries).
		Create(ctx, userModel.NewIncompleteUser(admin, "admin@copy.test", time.Now()))
	require.NoError(t, err)
	infra := true
	// Copying an event connects its modules: somebody without the use of them does not get them that way.
	_, err = f.uc.CreateEvent(ctx, event.CreateEventInput{
		Tag:                   "copy",
		Name:                  "Copy",
		AvailableFrom:         time.Now(),
		CreatedBy:             admin,
		InfrastructureAllowed: &infra,
		CopyFromEventID:       f.eventID,
	})
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotAvailable.Err())
	// The refusal names the modules to ask for.
	var refusal interface{ PublicContext() map[string]any }
	require.ErrorAs(t, err, &refusal)
	var used []string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT array_agg(DISTINCT e.name ORDER BY e.name) FROM event_exercises ee JOIN exercises e ON e.id = ee.exercise_id WHERE ee.event_id = $1 AND ee.status = 0 AND e.scope = 0`, f.eventID).Scan(&used))
	require.NotEmpty(t, used)
	require.ElementsMatch(t, used, refusal.PublicContext()[eventExerciseModel.ContextModules])
	mustUseEveryModule(t, f.db, admin)
	view, err := f.uc.CreateEvent(ctx, event.CreateEventInput{
		Tag:                   "copy",
		Name:                  "Copy",
		AvailableFrom:         time.Now(),
		CreatedBy:             admin,
		InfrastructureAllowed: &infra,
		CopyFromEventID:       f.eventID,
	})
	require.NoError(t, err)
	copyID := view.ID

	require.Equal(
		t,
		3,
		f.count(t, `SELECT max_team_size FROM event_configs WHERE event_id = $1`, copyID),
		"settings come along",
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM event_configs WHERE event_id = $1 AND solves_visibility = 'count' AND NOT show_own_points AND results_detail = 'totals' AND team_detail = 'minimal'`,
			copyID,
		),
		"the participant visibility settings come along",
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM event_pages WHERE event_id = $1 AND slug = 'rules'`,
			copyID,
		),
		"pages come along",
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM events WHERE id = $1 AND landing_document = '{"blocks":[1]}'::jsonb`,
			copyID,
		),
	)
	require.Equal(
		t,
		1,
		f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND lifecycle_configured`, copyID),
		"the schedule is copied",
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 1`,
			copyID,
			helper.ID,
		),
		"organizers come along",
	)
	require.Zero(
		t,
		f.count(t, `SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND role = 0`, copyID),
		"neither the creator nor the head of the source heads the copy: the head is named",
	)

	sets := f.count(
		t,
		`SELECT count(*) FROM event_exercises WHERE event_id = $1 AND status = 0`,
		f.eventID,
	)
	require.Equal(
		t,
		sets,
		f.count(
			t,
			`SELECT count(*) FROM event_exercises WHERE event_id = $1 AND status = 0`,
			copyID,
		),
	)
	require.Equal(
		t,
		0,
		f.count(
			t,
			`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1 AND ec.published`,
			copyID,
		),
		"not published",
	)
	require.Equal(
		t,
		f.count(
			t,
			`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1`,
			f.eventID,
		),
		f.count(
			t,
			`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1`,
			copyID,
		),
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1 AND ec.points = 250`,
			copyID,
		),
		"the task keeps its points",
	)
	require.Equal(
		t,
		1,
		f.count(
			t,
			`SELECT count(*) FROM event_challenge_prerequisites p JOIN event_challenges c ON c.id = p.challenge_id
		JOIN event_exercises ee ON ee.id = c.event_exercise_id WHERE ee.event_id = $1`,
			copyID,
		),
		"prerequisites are remapped",
	)

	for table, column := range map[string]string{"event_participants": "event_id", "event_team_stands": "event_id", "team_challenges": "event_id", "challenge_attempts": "event_id"} {
		require.Zero(
			t,
			f.count(t, `SELECT count(*) FROM `+table+` WHERE `+column+` = $1`, copyID),
			table,
		)
	}
	require.Zero(
		t,
		f.count(
			t,
			`SELECT count(*) FROM event_teams WHERE event_id = $1 AND NOT moderators`,
			copyID,
		),
		"no teams",
	)
	require.NotZero(
		t,
		f.count(t, `SELECT count(*) FROM event_teams WHERE event_id = $1`, f.eventID),
		"the source keeps its teams",
	)
}

func TestCreateEventAsACopyOfAMissingEventFails(t *testing.T) {
	f := newStandFixture(t)
	_, err := f.uc.CreateEvent(context.Background(), event.CreateEventInput{
		Tag:             "ghost",
		Name:            "Ghost",
		AvailableFrom:   time.Now(),
		CreatedBy:       f.ownerID,
		CopyFromEventID: uuid.Must(uuid.NewV7()),
	})
	require.Error(t, err)
}
