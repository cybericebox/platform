package event_test

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// permanentAges is how many days ago each moment of a permanent event happened; a negative number: it never did.
type permanentAges struct {
	status                                                   participantModel.Status
	joined, decided, answered, uploaded, admitted, teamField int
}

const never = -1

func (f *flagAttemptFixture) sql(t *testing.T, query string, args ...any) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), query, args...)
	require.NoError(t, err)
}

// permanent gives the event no end and sets the moments the retention of the sensitive data is counted from.
func (f *flagAttemptFixture) permanent(t *testing.T, a permanentAges) {
	t.Helper()
	ago := func(column string) string {
		return "CASE WHEN " + column + " < 0 THEN NULL ELSE now() - make_interval(days => " + column + ") END"
	}
	f.sql(t, `UPDATE events SET lifecycle_configured = true, manual_finished_at = NULL, publish_at = now() - interval '400 days',
		start_at = now() - interval '399 days', finish_at = NULL, withdraw_at = NULL, archive_at = NULL WHERE id = $1`, f.eventID)
	f.sql(t, "UPDATE event_participants SET status = $3, created_at = now() - make_interval(days => $4), decided_at = "+ago("$5::int")+" WHERE event_id = $1 AND user_id = $2",
		f.eventID, f.captainID, int16(a.status), a.joined, a.decided)
	f.sql(t, "UPDATE event_form_answers SET submitted_at = now() - make_interval(days => $2), sensitive_changed_at = NULL WHERE user_id = $1", f.captainID, a.answered)
	f.sql(t, "UPDATE event_answer_files SET attached_at = now() - make_interval(days => $2), created_at = now() - make_interval(days => $2) WHERE event_id = $1", f.eventID, a.uploaded)
	// The trigger would write its own moments over the ones of the case.
	f.sql(t, "ALTER TABLE event_teams DISABLE TRIGGER event_teams_mark_retention")
	f.sql(t, "UPDATE event_teams SET admitted_at = "+ago("$2::int")+", sensitive_changed_at = "+ago("$3::int")+" WHERE id = $1", f.blueID, a.admitted, a.teamField)
	f.sql(t, "ALTER TABLE event_teams ENABLE TRIGGER event_teams_mark_retention")
}

func TestSensitiveAnswersOfAPermanentEvent(t *testing.T) {
	approved := participantModel.StatusApproved
	// kept: the answer, its file, the team field.
	for name, c := range map[string]struct {
		ages               permanentAges
		answer, file, team bool
	}{
		"accepted lately":                        {permanentAges{approved, 100, 10, 100, 100, 10, 100}, true, true, true},
		"accepted long ago":                      {permanentAges{approved, 100, 31, 40, 40, 31, 40}, false, false, false},
		"answered after the acceptance":          {permanentAges{approved, 100, 90, 10, 10, 90, 10}, true, true, true},
		"no manual acceptance: from taking part": {permanentAges{approved, 31, never, 31, 31, 31, never}, false, false, false},
		"taking part lately without a decision":  {permanentAges{approved, 10, never, 10, 10, 10, never}, true, true, true},
		"an application that waits":              {permanentAges{participantModel.StatusPending, 200, never, 200, 200, never, 200}, true, true, true},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			f.sensitiveData(t)
			f.permanent(t, c.ages)
			f.purgeSensitive(t)
			state := f.sensitiveState(t)
			require.Equal(t, c.answer, contains(state.answers, "passport"), "the answer: %s", state.answers)
			require.Equal(t, c.file, state.files == 1, "the file")
			require.Equal(t, c.team, contains(state.extra, "coach_phone"), "the team field: %s", state.extra)
			require.Contains(t, state.answers, "city", "other answers stay")
			require.Contains(t, state.extra, "school")
		})
	}
}

// A permanent event that was finished by hand keeps the earlier of the two terms; an event started by the button has a
// planned finish and is not permanent while it waits for the press.
func TestSensitiveAnswersOfAPermanentEventFinishedOrPlanned(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.sensitiveData(t)
	recent := permanentAges{participantModel.StatusApproved, 100, 5, 100, 100, 5, 100}

	f.permanent(t, recent)
	f.sql(t, "UPDATE events SET manual_finished_at = now() - interval '31 days' WHERE id = $1", f.eventID)
	f.purgeSensitive(t)
	require.NotContains(t, f.sensitiveState(t).answers, "passport", "the finish came first")

	g := newFlagAttemptFixture(t)
	g.sensitiveData(t)
	g.permanent(t, permanentAges{participantModel.StatusApproved, 100, 90, 90, 90, 90, 90})
	g.sql(t, "UPDATE events SET start_mode = 1, planned_start_at = NULL, planned_finish_at = now() + interval '30 days' WHERE id = $1", g.eventID)
	g.purgeSensitive(t)
	require.Contains(t, g.sensitiveState(t).answers, "passport")
}

// The moments nothing else keeps: the change of a sensitive answer by staff, the admission of a team and the writing of a
// sensitive team field.
func TestSensitiveRetentionMarks(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.sensitiveData(t)
	marked := func(query string) bool {
		var v bool
		require.NoError(t, f.db.Pool.QueryRow(context.Background(), query).Scan(&v))
		return v
	}
	require.True(t, marked("SELECT sensitive_changed_at IS NOT NULL AND admitted_at IS NOT NULL FROM event_teams WHERE extra_fields ? 'coach_phone'"))
	require.False(t, marked("SELECT sensitive_changed_at IS NOT NULL FROM event_form_answers"))
	f.sql(t, `UPDATE event_form_answers SET answers = answers || '{"city":"Lviv"}'`)
	require.False(t, marked("SELECT sensitive_changed_at IS NOT NULL FROM event_form_answers"), "another answer changed")
	f.sql(t, `UPDATE event_form_answers SET answers = answers || '{"passport":"CD654321"}'`)
	require.True(t, marked("SELECT sensitive_changed_at IS NOT NULL FROM event_form_answers"))

	f.sql(t, "UPDATE event_teams SET sensitive_changed_at = NULL")
	f.sql(t, `UPDATE event_teams SET extra_fields = extra_fields - 'coach_phone'`)
	require.False(t, marked("SELECT bool_or(sensitive_changed_at IS NOT NULL) FROM event_teams"), "removing is not writing")
}

func contains(text, part string) bool { return strings.Contains(text, part) }

// An erased answer was given: the person and the team are not asked for it again and not blocked, the pages say it was
// deleted, and a new answer takes it off the list.
func TestErasedSensitiveAnswersAreNotAskedAgain(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.sensitiveData(t)
	// Both forms ask everyone and block submissions; the sensitive questions are required.
	required := `{"blocks":[{"id":"a","type":"field","key":"city","input":"text","label":"City","editable":true},{"id":"b","type":"field","key":"passport","input":"text","label":"Passport","sensitive":true,"required":true}]}`
	f.sql(t, "UPDATE event_form_versions SET document = $1::jsonb, required = true, require_existing = true, block_submissions = true", required)
	f.sql(t, `UPDATE event_team_field_configs SET required = true, require_existing = true, block_submissions = true,
		document = '{"blocks":[{"id":"a","type":"field","key":"school","input":"text","label":"School"},{"id":"b","type":"field","key":"coach_phone","input":"text","label":"Coach","sensitive":true,"required":true}]}'`)
	f.endedDaysAgo(t, 31)
	f.purgeSensitive(t)
	f.sql(t, "UPDATE events SET finish_at = now() + interval '30 days', withdraw_at = now() + interval '60 days' WHERE id = $1", f.eventID)

	own, err := f.uc.GetOwnParticipantAnswers(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Equal(t, []string{"passport"}, own.ErasedAnswers)
	require.Empty(t, own.Missing)
	require.False(t, own.Blocking)
	// Another answer can be changed without giving the erased one again.
	_, err = f.uc.UpdateOwnParticipantAnswers(ctx, f.eventID, f.captainID, map[string]any{"city": "Lviv"})
	require.NoError(t, err)
	var missing int
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT fields_missing FROM event_participants WHERE event_id = $1 AND user_id = $2", f.eventID, f.captainID).Scan(&missing))
	require.Zero(t, missing)

	team, err := f.uc.GetOwnTeam(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Equal(t, []string{"coach_phone"}, team.ErasedFields)
	require.Empty(t, team.MissingFields)
	require.False(t, team.BlockingFields)

	list, err := f.uc.ListTeams(ctx, event.ListTeamsFilter{EventID: f.eventID})
	require.NoError(t, err)
	found := false
	for _, v := range list.Teams {
		if v.ID == f.blueID {
			found = true
			require.Equal(t, []string{"coach_phone"}, v.ErasedFields)
		}
	}
	require.True(t, found)

	answered, err := f.uc.UpdateOwnParticipantAnswers(ctx, f.eventID, f.captainID, map[string]any{"passport": "EF000000"})
	require.NoError(t, err)
	require.Empty(t, answered.ErasedAnswers)
	f.sql(t, `UPDATE event_teams SET extra_fields = extra_fields || '{"coach_phone":"+380500000000"}' WHERE id = $1`, f.blueID)
	team, err = f.uc.GetOwnTeam(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Empty(t, team.ErasedFields)
}
