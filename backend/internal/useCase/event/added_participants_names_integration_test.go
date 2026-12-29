package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Until an added person answers, the name of their account is told nowhere: the organizer sees the address they typed,
// everybody else a neutral name. After the answer the name is shown. Each case is one place that shows people.
func TestNameOfAnAddedPersonIsHiddenEverywhereUntilTheyAnswer(t *testing.T) {
	for _, individual := range []bool{false, true} {
		t.Run(map[bool]string{false: "team event", true: "individual event"}[individual], func(t *testing.T) {
			f := newToolsFixture(t)
			ctx := context.Background()
			exec := func(sql string, args ...any) {
				t.Helper()
				_, err := f.db.Pool.Exec(ctx, sql, args...)
				require.NoError(t, err)
			}
			const email = "hidden@tools.test"
			userID := f.user(t, email)
			exec(`UPDATE users SET first_name = 'Zlatan', last_name = 'Ibrahimovic', status = 'active' WHERE id = $1`, userID)

			var teamID uuid.UUID
			var results []event.ParticipantInvitationResult
			var err error
			if individual {
				exec(`UPDATE event_configs SET participation = 0 WHERE event_id = $1`, f.eventID)
				results, err = f.uc.InviteParticipants(ctx, f.eventID, f.ownerID, []event.ParticipantInvitationInput{{Email: email}}, false)
			} else {
				teamID, _ = f.newTeam(t, "Alpha")
				results, err = f.uc.InviteTeamMembers(ctx, f.eventID, teamID, f.ownerID, []event.ParticipantInvitationInput{{Email: email}}, false)
			}
			require.NoError(t, err)
			require.Empty(t, results[0].Code)
			if individual {
				require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT team_id FROM event_participants WHERE event_id = $1 AND user_id = $2`, f.eventID, userID).Scan(&teamID))
			}

			formID, versionID, pageID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			exec(`INSERT INTO event_forms (id, event_id, title, purpose, enabled, required, created_at, updated_at) VALUES ($1, $2, 'Form', 'other', true, false, now(), now())`, formID, f.eventID)
			exec(`INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at) VALUES ($1, $2, $3, 1, true, false, '{}', now())`, versionID, formID, f.eventID)
			exec(`INSERT INTO event_form_answers (event_id, user_id, form_version_id, answers, submitted_at, team_id) VALUES ($1, $2, $3, '{}', now(), $4)`, f.eventID, userID, versionID, uuid.Nil)
			exec(`INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
				VALUES ($1, $2, 'rules', 'Rules', '{}', 0, 0, 0, now(), now(), now())`, pageID, f.eventID)
			exec(`INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at) VALUES ($1, $2, '["task.submit"]', 1, now())`, pageID, f.eventID)
			exec(`INSERT INTO notification_dispatches (id, notification_type, recipient_user_id, status, scope_event_id) VALUES ($1, 'participant.invitation.sent', $2, 'done', $3)`,
				uuid.Must(uuid.NewV7()), userID, f.eventID)

			q := f.db.Queries
			places := map[string]func() any{
				"participants list": func() any {
					res, err := f.uc.ListParticipants(ctx, event.ListParticipantsFilter{EventID: f.eventID, PageSize: 50})
					require.NoError(t, err)
					return res
				},
				"participants table and export": func() any {
					res, err := f.uc.ListParticipantsTable(ctx, event.ParticipantsTableQuery{EventID: f.eventID, PageSize: 50})
					require.NoError(t, err)
					return res
				},
				"participants table search": func() any {
					res, err := f.uc.ListParticipantsTable(ctx, event.ParticipantsTableQuery{EventID: f.eventID, PageSize: 50, Search: "Zlatan"})
					require.NoError(t, err)
					return res.Participants
				},
				"person details": func() any {
					res, err := f.uc.GetParticipantDetail(ctx, f.eventID, userID)
					require.NoError(t, err)
					return res
				},
				"teams list": func() any {
					res, err := f.uc.ListTeams(ctx, event.ListTeamsFilter{EventID: f.eventID, PageSize: 50})
					require.NoError(t, err)
					return res
				},
				"teams table": func() any {
					res, err := f.uc.ListTeamsTable(ctx, event.TeamsTableQuery{EventID: f.eventID, PageSize: 50})
					require.NoError(t, err)
					return res
				},
				"teams table search": func() any {
					res, err := f.uc.ListTeamsTable(ctx, event.TeamsTableQuery{EventID: f.eventID, PageSize: 50, Search: "Zlatan"})
					require.NoError(t, err)
					return res.Teams
				},
				"results of the organizer": func() any {
					res, err := f.uc.GetManageResults(ctx, f.eventID)
					require.NoError(t, err)
					return res
				},
				"public names of the person and the team (boards, screens)": func() any {
					var person, team string
					require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_participant_public_name($1, $2), event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)
						FROM event_teams t WHERE t.id = $3`, f.eventID, userID, teamID).Scan(&person, &team))
					return []string{person, team}
				},
				"form answers and their export": func() any {
					res, err := q.ListEventFormAnswers(ctx, postgres.ListEventFormAnswersParams{EventID: f.eventID, FormID: formID})
					require.NoError(t, err)
					return res
				},
				"journal names": func() any {
					res, err := q.ListEventJournalLabels(ctx, postgres.ListEventJournalLabelsParams{EventID: f.eventID, WithPeople: true, PersonIds: []uuid.UUID{userID}})
					require.NoError(t, err)
					return res
				},
				"journal search": func() any {
					res, err := q.SearchEventJournalNames(ctx, postgres.SearchEventJournalNamesParams{EventID: f.eventID, Search: "Zlatan", WithPeople: true})
					require.NoError(t, err)
					if len(res) > 0 {
						return "Zlatan found"
					}
					return res
				},
				"people of a rules page": func() any {
					res, err := q.ListEventPageGatePeople(ctx, postgres.ListEventPageGatePeopleParams{EventID: f.eventID, PageID: pageID,
						CursorCreatedAt: time.Now().AddDate(1, 0, 0), CursorID: uuid.Must(uuid.FromString("ffffffff-ffff-ffff-ffff-ffffffffffff")), LimitVal: 50})
					require.NoError(t, err)
					return res
				},
				"not yet tried (analytics)": func() any {
					res, err := q.ListEventDropOffParticipants(ctx, postgres.ListEventDropOffParticipantsParams{EventID: f.eventID, RowLimit: 50})
					require.NoError(t, err)
					return res
				},
				"mail journal": func() any {
					res, err := q.ListDispatches(ctx, postgres.ListDispatchesParams{EventFilters: []uuid.UUID{f.eventID}, LimitVal: 50})
					require.NoError(t, err)
					return res
				},
				"mail journal search": func() any {
					res, err := q.ListDispatches(ctx, postgres.ListDispatchesParams{EventFilters: []uuid.UUID{f.eventID}, RecipientFilter: "Zlatan", LimitVal: 50})
					require.NoError(t, err)
					return res
				},
			}
			shown := func(place func() any) string {
				raw, err := json.Marshal(place())
				require.NoError(t, err)
				return string(raw)
			}

			for name, place := range places {
				got := shown(place)
				require.NotContains(t, got, "Zlatan", name)
				require.NotContains(t, got, "Ibrahimovic", name)
			}
			exec(`UPDATE event_participants SET confirmed_at = now() WHERE event_id = $1 AND user_id = $2`, f.eventID, userID)
			for name, place := range places {
				// A team of several people is named by itself.
				if !individual && name == "results of the organizer" {
					continue
				}
				require.Contains(t, shown(place), "Zlatan", "%s after the answer", name)
			}
		})
	}
}
