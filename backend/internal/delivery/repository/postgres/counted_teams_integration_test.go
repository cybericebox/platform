package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventActivityRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventActivityModel "github.com/cybericebox/platform/backend/internal/model/eventActivity"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// ctTeam is one team of the counted-teams data set: its own user, its board of the seeded
// challenge and, when withMember is set, an approved participant (a team without one has no
// members, so it is not admitted).
type ctTeam struct {
	id, user, board uuid.UUID
}

func ctNewTeam(t *testing.T, db *testhelpers.TestDB, f anFixture, name string, hidden, withMember bool) ctTeam {
	t.Helper()
	user := mustSeedUser(t, db, "ct-"+name+"-"+f.event.String()+"@test.test")
	team := eaTeam(t, db, f.event, user, name)
	if withMember {
		rtExec(t, db, `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, 2, $3, $4, 0)`, f.event, user, anStart, team)
	}
	if !withMember {
		rtExec(t, db, `UPDATE event_teams SET member_count = 0 WHERE id = $1`, team)
	}
	if hidden {
		rtExec(t, db, `UPDATE event_teams SET hidden = true WHERE id = $1`, team)
	}
	tc, err := db.Queries.CreateTeamChallenge(context.Background(), postgres.CreateTeamChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventID: f.event, EventTeamID: team, EventChallengeID: f.challenge,
		Snapshot: []byte(`{}`), ExpectedFlag: "ICE{x}", Readiness: 2, CreatedAt: anStart,
	})
	if err != nil {
		t.Fatal(err)
	}
	return ctTeam{id: team, user: user, board: tc.ID}
}

func ctAttempt(t *testing.T, db *testhelpers.TestDB, f anFixture, team ctTeam, correct bool, at time.Time) {
	t.Helper()
	if _, err := db.Queries.CreateChallengeAttempt(context.Background(), postgres.CreateChallengeAttemptParams{
		ID: uuid.Must(uuid.NewV7()), EventID: f.event, EventTeamID: team.id, TeamChallengeID: team.board,
		UserID: team.user, Answer: "ICE{?}", Correct: correct, ReceivedAt: at, CreatedAt: at,
	}); err != nil {
		t.Fatal(err)
	}
	if correct {
		if err := db.Queries.UpsertTeamChallengeSolve(context.Background(), postgres.UpsertTeamChallengeSolveParams{TeamChallengeID: team.board, SolvedAt: at}); err != nil {
			t.Fatal(err)
		}
	}
}

func ctHint(t *testing.T, db *testhelpers.TestDB, f anFixture, team ctTeam, at time.Time) {
	t.Helper()
	rtExec(t, db, `INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
VALUES ($1, $2, $3, $4, $5, $6, $7, 10)`, team.board, uuid.Must(uuid.NewV7()), f.event, team.id, f.challenge, team.user, at)
}

// One data set, every number that says "how many teams / solves / attempts": the scoreboard and
// each analytics read must agree on which teams count. The set has a visible team that solved
// (Blue), a visible team that only tried (Red), a hidden team that solved (Hidden), a team with
// no members, so not admitted, that solved (Draft), and the moderators team that solved.
func TestCountedTeams_ScoreboardAndAnalyticsAgree(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := eventAnalyticsRepo.New(db.Queries)
	f := anSeed(t, db, "ctagree")

	rtExec(t, db, `UPDATE event_challenges SET published = true, snapshot = '{"name":"Web 1","difficulty":"easy"}' WHERE id = $1`, f.challenge)
	blue := ctTeam{id: f.team, user: f.user, board: f.teamChallenge}
	red := ctNewTeam(t, db, f, "Red", false, true)
	hidden := ctNewTeam(t, db, f, "Hidden", true, true)
	draft := ctNewTeam(t, db, f, "Draft", false, false)
	moderators := ctTeam{id: f.moderators, user: f.user, board: f.modChallenge}

	ctAttempt(t, db, f, blue, false, anStart.Add(1*time.Minute))
	ctAttempt(t, db, f, blue, true, anStart.Add(2*time.Minute))
	ctAttempt(t, db, f, red, false, anStart.Add(3*time.Minute))
	ctAttempt(t, db, f, hidden, false, anStart.Add(1*time.Minute))
	ctAttempt(t, db, f, hidden, true, anStart.Add(1*time.Minute+30*time.Second))
	ctAttempt(t, db, f, draft, true, anStart.Add(30*time.Second))
	ctAttempt(t, db, f, moderators, true, anStart.Add(20*time.Second))
	ctHint(t, db, f, blue, anStart.Add(time.Minute))
	ctHint(t, db, f, hidden, anStart.Add(time.Minute))
	opens := func(team ctTeam, at time.Time) {
		if err := eventActivityRepo.New(db.Queries).Append(ctx, eventActivityModel.TaskOpened(f.event, team.user, team.id, f.challenge, at)); err != nil {
			t.Fatal(err)
		}
	}
	opens(blue, anStart.Add(10*time.Second))
	opens(hidden, anStart.Add(10*time.Second))
	opens(draft, anStart.Add(10*time.Second))
	if err := repo.RefreshBuckets(ctx, f.event); err != nil {
		t.Fatal(err)
	}

	// What the scoreboard says is the reference: who competes and what they solved.
	board, err := db.Queries.ListEventScoreboard(ctx, postgres.ListEventScoreboardParams{EventID: f.event})
	if err != nil {
		t.Fatal(err)
	}
	competing := map[uuid.UUID]bool{}
	var boardSolved int64
	for _, row := range board {
		competing[row.TeamID] = true
		boardSolved += row.Solved
	}
	if len(board) != 2 || !competing[blue.id] || !competing[red.id] || boardSolved != 1 {
		t.Fatalf("scoreboard teams=%d solved=%d: %+v", len(board), boardSolved, board)
	}
	const wantAttempts, wantSolves = 3, 1 // Blue 2 + Red 1; Blue's one solve

	period := anStart
	window := postgres.ListEventAnalyticsTaskStatsParams{EventID: f.event, FromAt: period, ToAt: period.Add(4 * time.Hour)}

	t.Run("overview", func(t *testing.T) {
		o, err := db.Queries.GetEventAnalyticsOverview(ctx, postgres.GetEventAnalyticsOverviewParams{EventID: f.event, ActiveSince: anStart.Add(-time.Hour)})
		if err != nil {
			t.Fatal(err)
		}
		if o.Attempts != wantAttempts || o.Solves != wantSolves || o.HintsOpened != 1 || o.HintPoints != 10 {
			t.Fatalf("overview attempts=%d solves=%d hints=%d/%d", o.Attempts, o.Solves, o.HintsOpened, o.HintPoints)
		}
		// Registered teams keep the one that is not admitted yet; admitted ones are the scoreboard's.
		if o.TeamsAdmitted != int64(len(board)) || o.TeamsTotal != int64(len(board))+1 {
			t.Fatalf("overview teams total=%d admitted=%d, scoreboard has %d", o.TeamsTotal, o.TeamsAdmitted, len(board))
		}
		if o.ParticipantsApproved != 2 || o.ParticipantsRegistered != 2 {
			t.Fatalf("overview participants registered=%d approved=%d, want the two visible members", o.ParticipantsRegistered, o.ParticipantsApproved)
		}
	})

	t.Run("tasks", func(t *testing.T) {
		stats, err := db.Queries.ListEventAnalyticsTaskStats(ctx, window)
		if err != nil {
			t.Fatal(err)
		}
		var attempts, solves, tried, opened int64
		for _, s := range stats {
			attempts += s.Attempts
			solves += s.Solves
			tried += s.TeamsTried
			opened += s.TeamsOpened
			if s.Solves > 0 && s.FirstBloodTeam != "Blue" {
				t.Fatalf("first blood is %q", s.FirstBloodTeam)
			}
		}
		if attempts != wantAttempts || solves != wantSolves || tried != 2 || opened != 1 {
			t.Fatalf("task stats attempts=%d solves=%d tried=%d opened=%d", attempts, solves, tried, opened)
		}
	})

	t.Run("matrix and heatmap", func(t *testing.T) {
		cells, err := db.Queries.ListEventAnalyticsMatrix(ctx, postgres.ListEventAnalyticsMatrixParams{EventID: f.event, FromAt: window.FromAt, ToAt: window.ToAt})
		if err != nil {
			t.Fatal(err)
		}
		var attempts, solved int64
		for _, c := range cells {
			if !competing[c.TeamID] {
				// The table lists hidden teams too, marked; they are outside the totals.
				var hidden bool
				if scanErr := db.Pool.QueryRow(ctx, `SELECT hidden FROM event_teams WHERE id = $1`, c.TeamID).Scan(&hidden); scanErr != nil || !hidden {
					t.Fatalf("matrix lists a team that is not on the scoreboard: %s", c.TeamID)
				}
				continue
			}
			attempts += c.Attempts
			if c.SolvedAt.Valid {
				solved++
			}
		}
		if attempts != wantAttempts || solved != wantSolves {
			t.Fatalf("matrix attempts=%d solved=%d", attempts, solved)
		}
		heat, err := db.Queries.ListEventAnalyticsHeatmap(ctx, postgres.ListEventAnalyticsHeatmapParams{EventID: f.event, FromAt: window.FromAt, ToAt: window.ToAt})
		if err != nil {
			t.Fatal(err)
		}
		var heatAttempts, heatSolves int64
		for _, c := range heat {
			if !competing[c.TeamID] {
				t.Fatalf("heatmap lists a team that is not on the scoreboard: %s", c.TeamID)
			}
			heatAttempts += c.Attempts
			heatSolves += c.Solves
		}
		if heatAttempts != wantAttempts || heatSolves != wantSolves {
			t.Fatalf("heatmap attempts=%d solves=%d", heatAttempts, heatSolves)
		}
	})

	t.Run("series", func(t *testing.T) {
		points, err := db.Queries.ListEventActivitySeries(ctx, postgres.ListEventActivitySeriesParams{EventID: f.event, FromAt: window.FromAt, ToAt: window.ToAt})
		if err != nil {
			t.Fatal(err)
		}
		var attempts, solves, opensTotal int64
		for _, p := range points {
			attempts += p.Attempts
			solves += p.Solves
			opensTotal += p.Opens
		}
		if attempts != wantAttempts || solves != wantSolves || opensTotal != 1 {
			t.Fatalf("event series attempts=%d solves=%d opens=%d", attempts, solves, opensTotal)
		}
		task, err := db.Queries.ListEventAnalyticsTaskSeries(ctx, postgres.ListEventAnalyticsTaskSeriesParams{EventID: f.event, ChallengeID: f.challenge, FromAt: window.FromAt, ToAt: window.ToAt})
		if err != nil {
			t.Fatal(err)
		}
		attempts, solves = 0, 0
		for _, p := range task {
			attempts += p.Attempts
			solves += p.Solves
		}
		if attempts != wantAttempts || solves != wantSolves {
			t.Fatalf("task series attempts=%d solves=%d", attempts, solves)
		}
	})

	t.Run("report", func(t *testing.T) {
		ranking, err := db.Queries.ListEventReportRanking(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		var attempts, solved int64
		for _, r := range ranking {
			if !competing[r.TeamID] {
				t.Fatalf("report ranking lists %s, which is not on the scoreboard", r.TeamID)
			}
			attempts += r.Attempts
			solved += r.Solved
		}
		if len(ranking) != len(board) || attempts != wantAttempts || solved != boardSolved {
			t.Fatalf("report ranking teams=%d attempts=%d solved=%d", len(ranking), attempts, solved)
		}
		tasks, err := db.Queries.ListEventReportTasks(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		var taskAttempts, taskSolves, hints int64
		for _, r := range tasks {
			taskAttempts += r.Attempts
			taskSolves += r.Solves
			hints += r.HintsUnlocked
		}
		if taskAttempts != wantAttempts || taskSolves != wantSolves || hints != 1 {
			t.Fatalf("report tasks attempts=%d solves=%d hints=%d", taskAttempts, taskSolves, hints)
		}
		funnel, err := db.Queries.GetEventReportFunnel(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		if funnel.TeamsAttempted != 2 || funnel.TeamsSolved != 1 || funnel.ParticipantsAttempted != 2 || funnel.ParticipantsOpened != 1 {
			t.Fatalf("report funnel %+v", funnel)
		}
	})

	t.Run("participants", func(t *testing.T) {
		funnel, err := db.Queries.GetEventParticipantFunnel(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		if funnel.Registered != 2 || funnel.Approved != 2 || funnel.InTeam != 2 || funnel.Attempted != 2 || funnel.Solved != 1 {
			t.Fatalf("participant funnel %+v", funnel)
		}
		fill, err := db.Queries.ListEventTeamFill(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		// Team fill is about registration: the team that is not admitted yet is the point of it.
		if len(fill) != 3 {
			t.Fatalf("team fill lists %d teams, want Blue, Red and the incomplete one", len(fill))
		}
		submissions, err := db.Queries.ListEventParticipantSubmissions(ctx, f.event)
		if err != nil {
			t.Fatal(err)
		}
		if len(submissions) != int(boardSolved) {
			t.Fatalf("submissions %d, scoreboard solves %d", len(submissions), boardSolved)
		}
		drop, err := db.Queries.ListEventDropOffParticipants(ctx, postgres.ListEventDropOffParticipantsParams{EventID: f.event, RowLimit: 10})
		if err != nil {
			t.Fatal(err)
		}
		if len(drop) != 0 {
			t.Fatalf("drop-off lists %d people: the hidden team's member never attempted nothing", len(drop))
		}
	})

	t.Run("platform", func(t *testing.T) {
		events, err := db.Queries.ListPlatformAnalyticsEvents(ctx, postgres.ListPlatformAnalyticsEventsParams{
			AsOf: anStart.Add(5 * time.Hour), FromAt: anStart.Add(-24 * time.Hour), ToAt: anStart.Add(24 * time.Hour), RowLimit: 10,
		})
		if err != nil {
			t.Fatal(err)
		}
		var row *postgres.ListPlatformAnalyticsEventsRow
		for i := range events {
			if events[i].EventID == f.event {
				row = &events[i]
			}
		}
		if row == nil || row.Teams != int64(len(board)) || row.Solves != boardSolved || row.TeamsSolved != 1 || row.Participants != 2 {
			t.Fatalf("platform event row %+v, scoreboard teams=%d solves=%d", row, len(board), boardSolved)
		}
		activity, err := db.Queries.GetPlatformOverviewActivity(ctx, postgres.GetPlatformOverviewActivityParams{
			FromAt: anStart.Add(-time.Hour), ToAt: anStart.Add(5 * time.Hour), PrevFrom: anStart.Add(-48 * time.Hour), PrevTo: anStart.Add(-24 * time.Hour),
		})
		if err != nil {
			t.Fatal(err)
		}
		if activity.Attempts != wantAttempts || activity.Solves != wantSolves {
			t.Fatalf("platform activity %+v", activity)
		}
	})

	// A team hidden or admitted later changes every number at once: nothing is stored per team.
	rtExec(t, db, `UPDATE event_teams SET hidden = true WHERE id = $1`, red.id)
	o, err := db.Queries.GetEventAnalyticsOverview(ctx, postgres.GetEventAnalyticsOverviewParams{EventID: f.event, ActiveSince: anStart.Add(-time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	points, err := db.Queries.ListEventActivitySeries(ctx, postgres.ListEventActivitySeriesParams{EventID: f.event, FromAt: window.FromAt, ToAt: window.ToAt})
	if err != nil {
		t.Fatal(err)
	}
	var attempts int64
	for _, p := range points {
		attempts += p.Attempts
	}
	if o.Attempts != 2 || attempts != 2 {
		t.Fatalf("after hiding Red: overview attempts=%d, series attempts=%d, want 2", o.Attempts, attempts)
	}
}
