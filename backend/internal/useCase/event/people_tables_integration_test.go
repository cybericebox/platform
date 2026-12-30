package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The page of people reads its tables page by page: search, what a person is, having a team and «needs attention» are
// the server's.
func TestPeopleTables(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	person := func(name string, status int, invited bool) (id uuid.UUID) {
		require.NoError(t, f.db.Pool.QueryRow(ctx, "INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', $2::text, 'first_name', $3::text, 'last_name', 'Person'))).* FROM users u WHERE u.id = $1 RETURNING id",
			f.captainID, name+"@people.test", name).Scan(&id))
		f.run(t, "INSERT INTO event_participants (event_id, user_id, status, invited, created_at) VALUES ($1, $2, $3, $4, now())", f.eventID, id, status, invited)
		return id
	}
	applicant := person("Applicant", 1, false)
	fresh := person("Fresh", 1, true)
	f.run(t, "UPDATE event_participants SET invitation_sent_at = now() WHERE event_id = $1 AND user_id = $2", f.eventID, fresh)
	stale := person("Stale", 1, true)
	f.run(t, "UPDATE event_participants SET invitation_sent_at = now() - interval '2 days' WHERE event_id = $1 AND user_id = $2", f.eventID, stale)
	alone := person("Alone", 2, false)

	people := func(search string, filters ...event.AnswerFilter) []uuid.UUID {
		got, err := f.uc.ListParticipantsTable(ctx, event.ParticipantsTableQuery{EventID: f.eventID, Search: search, Filters: filters, PageSize: 50})
		require.NoError(t, err)
		require.EqualValues(t, len(got.Participants), got.Total)
		out := []uuid.UUID{}
		for _, p := range got.Participants {
			out = append(out, p.UserID)
		}
		return out
	}
	is := func(key string, values ...string) event.AnswerFilter {
		return event.AnswerFilter{Key: key, Op: "any", Values: values}
	}
	require.ElementsMatch(t, []uuid.UUID{f.captainID, alone}, people("", is("@state", "member")))
	require.ElementsMatch(t, []uuid.UUID{applicant, fresh, stale}, people("", is("@state", "invited", "application")))
	require.ElementsMatch(t, []uuid.UUID{f.captainID}, people("", is("@inTeam", "in")))
	require.Len(t, people("", is("@inTeam", "none")), 4)
	attention := people("", event.AnswerFilter{Key: "@attention", Op: "bool", Value: true})
	require.Subset(t, attention, []uuid.UUID{applicant, stale})
	require.NotContains(t, attention, fresh)
	require.NotContains(t, attention, alone)
	page, err := f.uc.ListParticipantsTable(ctx, event.ParticipantsTableQuery{EventID: f.eventID, PageSize: 50})
	require.NoError(t, err)
	for _, p := range page.Participants {
		require.Equal(t, p.UserID == f.captainID, p.Captain, "only the captain of a team is marked")
	}

	var teamName string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT name FROM event_teams WHERE id = $1", f.blueID).Scan(&teamName))
	require.Contains(t, people(teamName), f.captainID, "found by the team")

	var captainEmail string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT email FROM users WHERE id = $1", f.captainID).Scan(&captainEmail))
	teams := func(search string, hide bool) []uuid.UUID {
		got, err := f.uc.ListTeamsTable(ctx, event.TeamsTableQuery{EventID: f.eventID, Search: search, HideEmails: hide, PageSize: 50})
		require.NoError(t, err)
		require.EqualValues(t, len(got.Teams), got.Total)
		out := []uuid.UUID{}
		for _, team := range got.Teams {
			out = append(out, team.ID)
		}
		return out
	}
	require.Equal(t, []uuid.UUID{f.blueID}, teams(captainEmail, false), "found by a member")
	require.Empty(t, teams(captainEmail, true), "masked addresses are not searched")

	troubled := func() []uuid.UUID {
		got, err := f.uc.ListTeamsTable(ctx, event.TeamsTableQuery{EventID: f.eventID, PageSize: 50, Filters: []event.AnswerFilter{{Key: "@attention", Op: "bool", Value: true}}})
		require.NoError(t, err)
		require.EqualValues(t, len(got.Teams), got.Total)
		out := []uuid.UUID{}
		for _, team := range got.Teams {
			out = append(out, team.ID)
		}
		return out
	}
	f.run(t, "UPDATE event_teams SET admitted_manually = true WHERE id = $1", f.blueID)
	require.NotContains(t, troubled(), f.blueID)
	f.run(t, "UPDATE event_teams SET member_count = 0, admitted_manually = false WHERE id = $1", f.blueID)
	require.Contains(t, troubled(), f.blueID, "short of people")
	f.run(t, "UPDATE event_teams SET admitted_manually = true WHERE id = $1", f.blueID)
	require.NotContains(t, troubled(), f.blueID, "let in by hand")
}
