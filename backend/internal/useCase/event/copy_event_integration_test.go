package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/testhelpers"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An event created as a copy gets the settings, pages, managers, schedule and task sets of the source (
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
	// Two parts, the first without a name; the module belongs to the second, which has no end.
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, keep_readable, rating_weight, created_at, updated_at)
		SELECT gen_random_uuid(), id, '', start_at, start_at + interval '10 minutes', false, 2, now(), now() FROM events WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	final := uuid.Must(uuid.NewV7())
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, created_at, updated_at)
		SELECT $2, id, 'Final', start_at + interval '20 minutes', now(), now() FROM events WHERE id = $1`, f.eventID, final)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, f.setOf(t, set.challenges[0]), final)
	require.NoError(t, err)

	// A registration form, team fields and a page that asks to agree.
	formID := uuid.Must(uuid.NewV7())
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_forms (id, event_id, title, purpose, enabled, required, created_at, updated_at)
		VALUES ($1, $2, 'Registration form', 'registration', true, true, now(), now())`, formID, f.eventID)
	require.NoError(t, err)
	for version, document := range map[int]string{1: `{"old":true}`, 2: `{"old":false}`} {
		_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at)
			VALUES (gen_random_uuid(), $1, $2, $3, true, true, $4::jsonb, now())`, formID, f.eventID, version, document)
		require.NoError(t, err)
	}
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_team_field_configs (event_id, version, enabled, required, document, updated_at) VALUES ($1, 3, true, false, '{"team":1}'::jsonb, now())`, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at, agree_text)
		SELECT id, event_id, '["challenge.view"]'::jsonb, 4, now(), 'I accept' FROM event_pages WHERE event_id = $1 AND slug = 'rules'`, f.eventID)
	require.NoError(t, err)

	// A screen of its own, shown to participants, on a page and opened by a link.
	shownScreen := uuid.Must(uuid.NewV7())
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_live_screens (id, event_id, position, name, format, published) VALUES ($1, $2, 5, 'Finals', 'rating', true)`, shownScreen, f.eventID)
	require.NoError(t, err)
	tx, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `UPDATE event_live_screens SET shown_to_participants = false WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `UPDATE event_live_screens SET shown_to_participants = true WHERE id = $1`, shownScreen)
	require.NoError(t, err)
	require.NoError(t, tx.Commit(ctx))
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_pages SET document = jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('id', 'res', 'type', 'results', 'screenId', $2::uuid::text)))
		WHERE event_id = $1 AND slug = 'rules'`, f.eventID, shownScreen)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_live_screens SET layout_draft = jsonb_build_object('logo', '/api/events/' || $2::uuid::text || '/content-images/x') WHERE id = $1`, shownScreen, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_live_screen_links (id, event_id, screen_id, token_hash, created_at) VALUES (gen_random_uuid(), $1, $2, decode(repeat('01', 32), 'hex'), now())`, f.eventID, shownScreen)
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
	create := event.CreateEventInput{Tag: "copy", Name: "Copy", AvailableFrom: time.Now(), CreatedBy: admin,
		InfrastructureAllowed: &infra, CopyFromEventID: f.eventID}
	// Who may create events but may not see into the source is told there is no such event, and learns no module of it.
	_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, admin)
	require.NoError(t, err)
	testhelpers.GiveRole(t, f.db, admin, createOnlyRole(t, f))
	ctx = asPerson(f, ctx)
	_, err = f.uc.CreateEvent(ctx, create)
	require.ErrorIs(t, err, eventModel.ErrEventNotFound.Err())
	list, err := f.uc.ListEvents(ctx, event.ListEventsFilter{CopySourceFor: admin})
	require.NoError(t, err)
	require.Empty(t, list.Events)
	require.Zero(t, list.Total)
	list, err = f.uc.ListEvents(ctx, event.ListEventsFilter{CopySourceFor: admin, Page: 1})
	require.NoError(t, err)
	require.Empty(t, list.Events)
	// A role on everything does not make the event one's own.
	testhelpers.GiveRole(t, f.db, admin, "admin")
	ctx = asPerson(f, context.Background())
	list, err = f.uc.ListEvents(ctx, event.ListEventsFilter{CopySourceFor: admin})
	require.NoError(t, err)
	require.Empty(t, list.Events)
	_, err = f.uc.CreateEvent(ctx, create)
	require.ErrorIs(t, err, eventModel.ErrEventNotFound.Err())
	mustOrganise(t, f, admin)
	ctx = asPerson(f, context.Background())
	list, err = f.uc.ListEvents(ctx, event.ListEventsFilter{CopySourceFor: admin})
	require.NoError(t, err)
	require.Len(t, list.Events, 1)
	// Copying an event connects its modules: somebody without the use of them does not get them that way.
	_, err = f.uc.CreateEvent(ctx, create)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotAvailable.Err())
	// The refusal names the modules to ask for.
	var refusal interface{ PublicContext() map[string]any }
	require.ErrorAs(t, err, &refusal)
	var used []string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT array_agg(DISTINCT e.name ORDER BY e.name) FROM event_exercises ee JOIN exercises e ON e.id = ee.exercise_id WHERE ee.event_id = $1 AND ee.status = 0 AND e.scope = 0`, f.eventID).Scan(&used))
	require.NotEmpty(t, used)
	require.ElementsMatch(t, used, refusal.PublicContext()[eventExerciseModel.ContextModules])
	mustUseEveryModule(t, f.db, admin)
	view, err := f.uc.CreateEvent(ctx, create)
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
	require.Equal(t, f.count(t, `SELECT count(*) FROM event_live_screens WHERE event_id = $1`, f.eventID),
		f.count(t, `SELECT count(*) FROM event_live_screens WHERE event_id = $1`, copyID), "the screens come along, no extra ones")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_live_screens s JOIN event_pages p ON p.event_id = s.event_id AND p.slug = 'rules'
		WHERE s.event_id = $1 AND s.name = 'Finals' AND s.shown_to_participants AND s.id <> $2 AND p.document->'blocks'->0->>'screenId' = s.id::text`, copyID, shownScreen), "the mark and the page block follow")
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_live_screen_links WHERE event_id = $1`, copyID), "screen links are not copied")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_live_screens WHERE event_id = $1 AND layout_draft->>'logo' = '/api/events/' || $1::uuid::text || '/content-images/x'`, copyID),
		"the pictures of a screen follow the copy")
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
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_stages WHERE event_id = $1 AND name = '' AND closes_at - opens_at = interval '10 minutes' AND NOT keep_readable AND rating_weight = 2`, copyID), "the first part keeps its shape")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_stages s WHERE s.event_id = $1 AND s.name = 'Final' AND s.closes_at IS NULL
		AND EXISTS (SELECT 1 FROM event_exercises ee WHERE ee.event_id = s.event_id AND ee.stage_id = s.id)`, copyID), "the open last part keeps its module")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events e WHERE id = $1 AND start_at = (SELECT min(opens_at) FROM event_stages WHERE event_id = e.id) AND finish_at = withdraw_at`, copyID), "the copy starts with its first part and ends at closing")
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
		published,
		f.count(
			t,
			`SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1 AND ec.published`,
			copyID,
		),
		"nothing publishes a task later, so the copy keeps the mark",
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
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_form_versions v JOIN event_forms form ON form.id = v.form_id
		WHERE form.event_id = $1 AND v.event_id = $1 AND form.purpose = 'registration' AND v.document = '{"old":false}'::jsonb`, copyID), "the newest questions")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_team_field_configs WHERE event_id = $1 AND document = '{"team":1}'::jsonb`, copyID))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_page_gates g JOIN event_pages p ON p.id = g.page_id AND p.event_id = g.event_id
		WHERE g.event_id = $1 AND p.slug = 'rules' AND g.version = 1 AND g.blocks ? 'challenge.view' AND g.agree_text = 'I accept'`, copyID), "the agreement follows its page")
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

// createOnlyRole is a platform role that creates events and sees their list, and nothing inside them.
func createOnlyRole(t *testing.T, f *standFixture) string {
	t.Helper()
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO access_roles (key, name, description, kind) VALUES ('creator', 'Creator', '', 'platform')`)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO access_role_rights (role_key, right_key) VALUES ('creator', 'event.see'), ('creator', 'event.create')`)
	require.NoError(t, err)
	return "creator"
}

// mustOrganise makes the person a manager of the fixture's event.
func mustOrganise(t *testing.T, f *standFixture, person uuid.UUID) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager') ON CONFLICT DO NOTHING`, f.eventID, person)
	require.NoError(t, err)
}

// asPerson puts on the context the checker of a request, which reads the roles from the database.
func asPerson(f *standFixture, ctx context.Context) context.Context {
	return rights.WithChecker(ctx, rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
}

// asAdministrator makes the person an administrator and returns the context of their request.
func asAdministrator(t *testing.T, f *standFixture, ctx context.Context, person uuid.UUID) context.Context {
	t.Helper()
	testhelpers.GiveRole(t, f.db, person, "admin")
	return asPerson(f, ctx)
}
