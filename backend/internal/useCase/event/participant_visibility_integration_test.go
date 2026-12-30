package event_test

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventResultRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

type visibilityFixture struct {
	f         *standFixture
	uc        *event.EventUseCase
	captainID uuid.UUID
	exec      func(query string, args ...any)
	block     *event.ResultsBlockRef
	link      string
}

// readerBlock is the results block of a public page a reader reads through (made once).
func (v *visibilityFixture) readerBlock(t *testing.T) *event.ResultsBlockRef {
	t.Helper()
	if v.block == nil {
		screen, err := v.uc.CreateLiveScreen(context.Background(), v.f.eventID, event.CreateLiveScreenInput{Name: "Results"})
		require.NoError(t, err)
		document := fmt.Sprintf(`{"blocks":[{"id":"res","type":"results","screenId":%q}]}`, screen.ID.String())
		v.exec(`INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
			VALUES ($1, $2, 'results', 'Results', $3::jsonb, $4, 0, 0, now(), now(), now())`, uuid.Must(uuid.NewV7()), v.f.eventID, document, int16(eventContentModel.PageVisibilityPublic))
		v.block = &event.ResultsBlockRef{Slug: "results", BlockID: "res"}
	}
	return v.block
}

// screenLinkAccess is the read of a screen opened with its link (issued once).
func (v *visibilityFixture) screenLinkAccess(t *testing.T) event.ResultsAccess {
	t.Helper()
	if v.link == "" {
		screens, err := v.uc.ListLiveScreens(context.Background(), v.f.eventID, false)
		require.NoError(t, err)
		require.NotEmpty(t, screens)
		issued, err := v.uc.IssueLiveScreenLink(context.Background(), v.f.eventID, screens[0].ID, v.f.ownerID, eventContentModel.LiveScreenExpiryNone)
		require.NoError(t, err)
		v.link = issued.Token
	}
	access := event.LiveScreenResultsAccess
	access.ScreenToken = v.link
	return access
}

// newVisibilityFixture: a running event with a public scoreboard, Red and Blue (Blue's captain is the reader), both
// teams solved the one static task (Red first), and Blue answered it once wrongly before.
func newVisibilityFixture(t *testing.T) *visibilityFixture {
	t.Helper()
	f := newStandFixture(t)
	ctx := context.Background()
	v := &visibilityFixture{f: f}
	v.exec = func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err, query)
	}
	v.exec(`UPDATE events SET infrastructure_allowed = false WHERE id = $1`, f.eventID)
	v.exec(`UPDATE event_configs SET scoreboard_visibility = $2 WHERE event_id = $1`, f.eventID, int16(eventConfigModel.VisibilityPublic))
	f.shiftLifecycle(t, -10*time.Minute, 2*time.Hour)
	v.uc = event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	require.NoError(t, v.uc.ReconcileEventStands(ctx))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&v.captainID))
	v.exec(`INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 0)`,
		f.eventID, v.captainID, int16(participantModel.StatusApproved), f.blueID)
	for i, team := range []uuid.UUID{f.blueID, f.redID} {
		v.exec(`INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
			SELECT id, now() - $3::int * interval '1 minute' FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, team, f.staticChallenge, 20-15*i)
	}
	var teamChallengeID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT id FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.staticChallenge).Scan(&teamChallengeID))
	attempts := challengeAttemptRepo.New(f.db.Queries)
	for i, answer := range []string{"ICE{wrong}", "ICE{right}"} {
		_, err := attempts.Create(ctx, challengeAttemptModel.Attempt{ID: uuid.Must(uuid.NewV7()), EventID: f.eventID, EventTeamID: f.blueID, TeamChallengeID: teamChallengeID, UserID: v.captainID,
			Answer: answer, Correct: i == 1, ReceivedAt: time.Now().Add(time.Duration(i-10) * time.Minute), CreatedAt: time.Now()})
		require.NoError(t, err)
	}
	return v
}

type visibilityCase struct {
	solves eventConfigModel.SolvesVisibility
	team   eventConfigModel.TeamDetail
}

// apply saves the settings through the organizer's use case, as the endpoint does.
func (v *visibilityFixture) apply(t *testing.T, c visibilityCase, freeze bool) {
	t.Helper()
	s := eventConfigModel.DefaultResultsSettings()
	s.SolvesVisibility, s.TeamDetail = c.solves, c.team
	if freeze {
		// the freeze started 10 minutes ago: Blue's solve (20 minutes ago) is before it, Red's (5 minutes ago) after
		s.FreezeEnabled, s.FreezeMinutes = true, 130
	}
	_, err := v.uc.UpdateResultsSettings(context.Background(), v.f.eventID, eventConfigModel.VisibilityPublic, s, v.f.ownerID)
	require.NoError(t, err)
}

func TestParticipantVisibilityOnTheBoardAndTheSolvesList(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	cases := []struct {
		name       string
		c          visibilityCase
		freeze     bool
		wantCount  *int64
		wantItems  int
		wantTotal  int64
		wantLast   bool
		wantPageIs eventConfigModel.SolvesVisibility
	}{
		{"names", visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailNormal}, false, ptr(int64(2)), 2, 2, true, eventConfigModel.SolvesNames},
		{"count", visibilityCase{eventConfigModel.SolvesCount, eventConfigModel.TeamDetailNormal}, false, ptr(int64(2)), 0, 2, true, eventConfigModel.SolvesCount},
		{"hidden", visibilityCase{eventConfigModel.SolvesHidden, eventConfigModel.TeamDetailNormal}, false, nil, 0, 0, true, eventConfigModel.SolvesHidden},
		{"no last answer", visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailMinimal}, false, ptr(int64(2)), 2, 2, false, eventConfigModel.SolvesNames},
		// the freeze cut-off applies in every mode that shows anything
		{"names frozen", visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailNormal}, true, ptr(int64(1)), 1, 1, true, eventConfigModel.SolvesNames},
		{"count frozen", visibilityCase{eventConfigModel.SolvesCount, eventConfigModel.TeamDetailNormal}, true, ptr(int64(1)), 0, 1, true, eventConfigModel.SolvesCount},
		{"hidden frozen", visibilityCase{eventConfigModel.SolvesHidden, eventConfigModel.TeamDetailNormal}, true, nil, 0, 0, true, eventConfigModel.SolvesHidden},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			v.apply(t, tc.c, tc.freeze)
			board, err := v.uc.ListOwnChallenges(ctx, v.f.eventID, v.captainID)
			require.NoError(t, err)
			require.Len(t, board, 1)
			if tc.wantCount == nil {
				require.Nil(t, board[0].SolveCount)
			} else {
				require.NotNil(t, board[0].SolveCount)
				require.Equal(t, *tc.wantCount, *board[0].SolveCount)
			}
			if tc.wantLast {
				require.NotNil(t, board[0].LastAnswer)
				require.Equal(t, "ICE{right}", board[0].LastAnswer.Answer)
				require.True(t, board[0].LastAnswer.Correct)
			} else {
				require.Nil(t, board[0].LastAnswer)
			}
			page, err := v.uc.ListChallengeSolves(ctx, v.f.eventID, v.captainID, v.f.staticChallenge, uuid.Nil, 30)
			require.NoError(t, err)
			require.Len(t, page.Items, tc.wantItems)
			require.Equal(t, tc.wantTotal, page.Total)
			require.Equal(t, tc.wantPageIs, page.Visibility)
		})
	}
}

func TestParticipantVisibilityLastAnswerIsOnlyTheOwnTeams(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	v.apply(t, visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailNormal}, false)
	extras, err := v.uc.GetSubmitExtras(ctx, v.f.eventID, v.captainID, v.f.staticChallenge)
	require.NoError(t, err)
	require.NotNil(t, extras.LastAnswer)
	require.Equal(t, "ICE{right}", extras.LastAnswer.Answer)
	require.True(t, extras.FirstSolveShown)
	// The other team answered nothing: nothing of Blue's reaches a Red reader (and Blue has no answer to leak to Red).
	v.apply(t, visibilityCase{eventConfigModel.SolvesCount, eventConfigModel.TeamDetailMinimal}, false)
	extras, err = v.uc.GetSubmitExtras(ctx, v.f.eventID, v.captainID, v.f.staticChallenge)
	require.NoError(t, err)
	require.Nil(t, extras.LastAnswer)
	require.False(t, extras.FirstSolveShown)
}

func TestParticipantVisibilityOnTheResults(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	reader := event.ResultsAccess{UserID: &v.captainID, Block: v.readerBlock(t)}
	ownerAccess := event.ResultsAccess{UserID: &v.f.ownerID}
	screen := v.screenLinkAccess(t)
	for _, tc := range []struct {
		solves    eventConfigModel.SolvesVisibility
		taskNamed bool // the timeline names the task
	}{
		{eventConfigModel.SolvesNames, true},
		{eventConfigModel.SolvesCount, false},
		{eventConfigModel.SolvesHidden, false},
	} {
		t.Run(string(tc.solves), func(t *testing.T) {
			v.apply(t, visibilityCase{tc.solves, eventConfigModel.TeamDetailNormal}, false)
			// effective at once: no wait for the shared cache
			snap, err := v.uc.GetResultsSnapshot(ctx, v.f.eventID, reader, false)
			require.NoError(t, err)
			require.Len(t, snap.Scoreboard, 2)
			// The table and the own results are the same for everybody who reads it: points, places and solves.
			for _, row := range snap.Scoreboard {
				require.Positive(t, row.Points)
				require.Positive(t, row.Rank)
				require.Positive(t, row.Solved)
			}
			require.NotEmpty(t, snap.Timeline)
			for _, item := range snap.Timeline {
				require.Equal(t, tc.taskNamed, item.EventChallengeID != uuid.Nil || item.ChallengeName != "")
			}
			mine, err := v.uc.GetOwnTeamResults(ctx, v.f.eventID, v.captainID)
			require.NoError(t, err)
			require.Positive(t, mine.Entry.Points)
			require.Positive(t, mine.Entry.Rank)
			stats, err := v.uc.GetParticipationStats(ctx, v.f.eventID, v.captainID)
			require.NoError(t, err)
			require.Positive(t, stats.Points)
			require.Positive(t, stats.Rank)
			// "you were first" is a fact about other teams: told only with names
			require.Equal(t, tc.solves.ShowsNames(), stats.Team.FirstBloods > 0 && anyFirstBlood(stats.Team.Solves))

			// Staff and the live screen always see everything, whatever is set.
			for name, access := range map[string]event.ResultsAccess{"staff": ownerAccess, "screen": screen} {
				snap, err = v.uc.GetResultsSnapshot(ctx, v.f.eventID, access, name == "screen")
				require.NoError(t, err, name)
				require.NotEmpty(t, snap.Timeline, name)
				for _, item := range snap.Timeline {
					require.NotEqual(t, uuid.Nil, item.EventChallengeID, name)
				}
			}
		})
	}
}

func anyFirstBlood(solves []event.ParticipationSolveView) bool {
	for _, s := range solves {
		if s.FirstBlood {
			return true
		}
	}
	return false
}

func ptr[T any](v T) *T { return &v }

// The live stream and the polling twin carry a solve (team and task) only to readers who may know it; the live screen
// and staff get every change whatever is set.
func TestParticipantVisibilityOnTheChangeStream(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	results := eventResultRepo.New(v.f.db.Queries)
	advance := func() int64 {
		payload, err := json.Marshal(map[string]any{"TeamID": v.f.redID, "EventChallengeID": v.f.staticChallenge, "SolvedAt": time.Now()})
		require.NoError(t, err)
		change, err := results.Advance(ctx, v.f.eventID, eventResultRepo.Change{Kind: eventResultRepo.ChangeTeamChallengeSolved, Payload: payload, CreatedAt: time.Now().UTC()})
		require.NoError(t, err)
		return change.Revision
	}
	kinds := func(access event.ResultsAccess, after int64) []string {
		replay, err := v.uc.ReplayLiveResults(ctx, v.f.eventID, access, after, access.Screen)
		require.NoError(t, err)
		out := make([]string, 0, len(replay.Changes))
		for _, change := range replay.Changes {
			out = append(out, change.Kind)
		}
		return out
	}
	solved, reload := string(eventResultRepo.ChangeTeamChallengeSolved), string(eventResultRepo.ChangeScoreboardRecalculated)
	reader, staff, screen := event.ResultsAccess{UserID: &v.captainID, Block: v.readerBlock(t)}, event.ResultsAccess{UserID: &v.f.ownerID}, v.screenLinkAccess(t)
	for _, tc := range []struct {
		name string
		c    visibilityCase
		want []string
	}{
		{"names", visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailNormal}, []string{solved}},
		{"count", visibilityCase{eventConfigModel.SolvesCount, eventConfigModel.TeamDetailNormal}, []string{reload}},
		{"hidden", visibilityCase{eventConfigModel.SolvesHidden, eventConfigModel.TeamDetailNormal}, []string{reload}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v.apply(t, tc.c, false)
			// settings change advanced the revision; read the cursor after it
			current, err := results.CurrentRevision(ctx, v.f.eventID)
			require.NoError(t, err)
			after := current.Revision
			advance()
			// A cut reader (a results block, a screen link) is never told who solved what:
			// it hears that the board was recalculated and reloads its own cut snapshot.
			require.Equal(t, []string{reload}, kinds(reader, after), "participant")
			require.Equal(t, []string{solved}, kinds(staff, after), "staff")
			require.Equal(t, []string{reload}, kinds(screen, after), "live screen")
		})
	}
}

// The organisers read what the settings keep from participants, and are told that participants do not see it.
func TestParticipantVisibilityOnThePreview(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	for _, tc := range []struct {
		name   string
		c      visibilityCase
		marked bool
	}{
		{"names", visibilityCase{eventConfigModel.SolvesNames, eventConfigModel.TeamDetailNormal}, false},
		{"count", visibilityCase{eventConfigModel.SolvesCount, eventConfigModel.TeamDetailNormal}, true},
		{"hidden", visibilityCase{eventConfigModel.SolvesHidden, eventConfigModel.TeamDetailNormal}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v.apply(t, tc.c, false)
			board, err := v.uc.ListModeratorsBoard(v.f.signedInFrom(ctx, v.f.ownerID), v.f.eventID)
			require.NoError(t, err)
			for _, item := range board {
				require.NotNil(t, item.SolveCount)
			}
			page, err := v.uc.ListModeratorsChallengeSolves(v.f.signedInFrom(ctx, v.f.ownerID), v.f.eventID, v.f.staticChallenge, uuid.Nil, 30)
			require.NoError(t, err)
			require.Len(t, page.Items, 2)
			require.Equal(t, eventConfigModel.SolvesNames, page.Visibility)
			require.Equal(t, tc.marked, page.HiddenFromParticipants)
			// the organizers' own results are never cut
			manage, err := v.uc.GetManageResults(ctx, v.f.eventID)
			require.NoError(t, err)
			for _, team := range manage.Teams {
				if team.TeamID == v.f.blueID || team.TeamID == v.f.redID {
					require.Positive(t, team.Points)
					require.Positive(t, team.Solved)
				}
			}
		})
	}
}

func TestLastAnswerSetting(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	for _, tc := range []struct {
		detail   eventConfigModel.TeamDetail
		wantLast bool
	}{
		{eventConfigModel.TeamDetailMinimal, false},
		{eventConfigModel.TeamDetailNormal, true},
		{eventConfigModel.TeamDetailFull, true}, // a value of earlier versions
	} {
		t.Run(string(tc.detail), func(t *testing.T) {
			v.apply(t, visibilityCase{eventConfigModel.SolvesNames, tc.detail}, false)
			board, err := v.uc.ListOwnChallenges(ctx, v.f.eventID, v.captainID)
			require.NoError(t, err)
			require.Len(t, board, 1)
			require.Equal(t, tc.wantLast, board[0].LastAnswer != nil)
			require.NotNil(t, board[0].SolvedAt, "solved or not is always told")
			extras, err := v.uc.GetSubmitExtras(ctx, v.f.eventID, v.captainID, v.f.staticChallenge)
			require.NoError(t, err)
			require.Equal(t, tc.wantLast, extras.LastAnswer != nil)
			settings, err := v.uc.GetResultsSettings(ctx, v.f.eventID)
			require.NoError(t, err)
			require.Equal(t, tc.wantLast, settings.ShowLastAnswer)
		})
	}
}

// The own total is always told; the place only while the table is visible to participants.
func TestOwnTeamResultsFollowTheScoreboardVisibility(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	for _, tc := range []struct {
		scoreboard eventConfigModel.Visibility
		wantRank   bool
	}{
		{eventConfigModel.VisibilityPublic, true},
		{eventConfigModel.VisibilityHidden, false},
	} {
		_, err := v.uc.UpdateResultsSettings(ctx, v.f.eventID, tc.scoreboard, eventConfigModel.DefaultResultsSettings(), v.f.ownerID)
		require.NoError(t, err)
		mine, err := v.uc.GetOwnTeamResults(ctx, v.f.eventID, v.captainID)
		require.NoError(t, err)
		require.Equal(t, tc.wantRank, mine.Entry.Rank > 0, "rank")
		require.Positive(t, mine.Entry.Points)
	}
}

// A fixed freeze time works for an event with and without an end; minutes before the end need one.
func TestFreezeAtAFixedTime(t *testing.T) {
	v := newVisibilityFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(v.f.db.Queries), rights.FactorsOff, nil))
	update := func(s eventConfigModel.ResultsSettings) (event.ResultsSettingsView, error) {
		return v.uc.UpdateResultsSettings(ctx, v.f.eventID, eventConfigModel.VisibilityPublic, s, v.f.ownerID)
	}
	fixed := func(at time.Time) eventConfigModel.ResultsSettings {
		s := eventConfigModel.DefaultResultsSettings()
		s.FreezeEnabled, s.FreezeStartMode, s.FreezeAt = true, eventConfigModel.FreezeStartAtTime, &at
		return s
	}
	// outside the event: refused
	for _, at := range []time.Time{time.Now().Add(-time.Hour), time.Now().Add(3 * time.Hour)} {
		_, err := update(fixed(at))
		require.ErrorIs(t, err, eventConfigModel.ErrResultsSettingsInvalid.Err())
	}
	// Blue solved 20 minutes ago, Red 5 minutes ago: a freeze of 8 minutes ago holds Red back.
	at := time.Now().Add(-8 * time.Minute).Truncate(time.Second)
	view, err := update(fixed(at))
	require.NoError(t, err)
	require.Equal(t, eventConfigModel.FreezeStartAtTime, view.FreezeStartMode)
	require.True(t, view.Freeze.FrozenAt.Equal(at))
	reader := event.ResultsAccess{UserID: &v.captainID, Block: v.readerBlock(t)}
	solves := func() (n int64) {
		snap, err := v.uc.GetResultsSnapshot(ctx, v.f.eventID, reader, false)
		require.NoError(t, err)
		for _, row := range snap.Scoreboard {
			n += int64(row.Solved)
		}
		return n
	}
	require.EqualValues(t, 1, solves())

	v.exec(`UPDATE events SET finish_at = NULL, withdraw_at = NULL WHERE id = $1`, v.f.eventID)
	view, err = update(fixed(at))
	require.NoError(t, err)
	require.Nil(t, view.Freeze.FinishAt)
	require.True(t, view.Freeze.FrozenAt.Equal(at))
	require.True(t, view.Freeze.Active)
	require.EqualValues(t, 1, solves())

	// an event without an end saves a freeze that is off with no time yet
	off := eventConfigModel.DefaultResultsSettings()
	off.FreezeStartMode = eventConfigModel.FreezeStartAtTime
	_, err = update(off)
	require.NoError(t, err)
	off.FreezeEnabled = true
	_, err = update(off)
	require.ErrorIs(t, err, eventConfigModel.ErrResultsSettingsInvalid.Err())

	// without an end there is nothing to count back from
	minutes := eventConfigModel.DefaultResultsSettings()
	minutes.FreezeEnabled = true
	_, err = update(minutes)
	require.ErrorIs(t, err, eventConfigModel.ErrResultsSettingsInvalid.Err())
}
