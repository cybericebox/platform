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

// The "Teams" reads: one solved and one failed board; the moderators team and a hidden team are never listed.
func TestEventAnalytics_Teams(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := eventAnalyticsRepo.New(db.Queries)
	f := anSeed(t, db, "anteams")
	rtExec(t, db, `UPDATE event_challenges SET published = true, snapshot = '{"name":"Web 1"}' WHERE id = $1`, f.challenge)
	red, redUser, redBoard := anSecondTeam(t, db, f)
	at := func(m int) time.Time { return anStart.Add(time.Duration(m) * time.Minute) }

	if err := eventActivityRepo.New(db.Queries).Append(ctx, eventActivityModel.TaskOpened(f.event, f.user, f.team, f.challenge, at(5))); err != nil {
		t.Fatal(err)
	}
	anAttempt(t, db, f, f.team, f.teamChallenge, false, at(10))
	anAttempt(t, db, f, f.team, f.teamChallenge, true, at(20))
	anAttempt(t, db, f, red, redBoard, false, at(30))
	anAttempt(t, db, f, red, redBoard, false, at(31))
	if err := db.Queries.UpsertTeamChallengeSolve(ctx, postgres.UpsertTeamChallengeSolveParams{TeamChallengeID: f.teamChallenge, SolvedAt: at(20)}); err != nil {
		t.Fatal(err)
	}
	rtExec(t, db, `
INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
VALUES ($1, $2, $3, $4, $5, $6, $7, 10)`, redBoard, uuid.Must(uuid.NewV7()), f.event, red, f.challenge, redUser, at(32))

	teams, err := repo.Teams(ctx, f.event, nil)
	if err != nil || len(teams) != 2 {
		t.Fatalf("teams = %+v err=%v", teams, err)
	}
	blue, reds := teams[0], teams[1]
	if blue.Name != "Blue" || blue.Solved != 1 || blue.Tasks != 1 || blue.Wrong != 1 || blue.Hints != 0 {
		t.Fatalf("blue = %+v", blue)
	}
	if reds.Name != "Red" || reds.Solved != 0 || reds.Wrong != 2 || reds.Hints != 1 {
		t.Fatalf("red = %+v", reds)
	}

	tasks, err := repo.TeamTasks(ctx, f.event, red)
	if err != nil || len(tasks) != 1 || tasks[0].SolvedAt != nil || tasks[0].Wrong != 2 || tasks[0].LastWrongAt == nil || !tasks[0].LastWrongAt.Equal(at(31)) {
		t.Fatalf("red tasks = %+v err=%v", tasks, err)
	}
	own, err := repo.TeamTasks(ctx, f.event, f.team)
	if err != nil || len(own) != 1 || own[0].SolvedAt == nil || !own[0].SolvedAt.Equal(at(20)) || own[0].ModuleName == "" {
		t.Fatalf("blue tasks = %+v err=%v", own, err)
	}

	members, err := repo.TeamMembers(ctx, f.event, f.team)
	if err != nil {
		t.Fatal(err)
	}
	solved := 0
	for _, m := range members {
		if m.Name == "" {
			t.Fatalf("member without a name: %+v", m)
		}
		solved += len(m.Solved)
	}
	if len(members) == 0 || solved != 1 {
		t.Fatalf("members = %+v", members)
	}

	actions, err := repo.TeamActions(ctx, f.event, f.team, 20)
	if err != nil || len(actions) != 3 {
		t.Fatalf("actions = %+v err=%v", actions, err)
	}
	if actions[0].Kind != "solved" || actions[1].Kind != "wrong" || actions[2].Kind != "opened" || actions[0].Challenge != "Web 1" {
		t.Fatalf("actions order = %+v", actions)
	}

	// The story: the same work seen task by task, without the moderators team.
	story, err := repo.StoryTeamTasks(ctx, f.event)
	if err != nil || len(story) != 2 {
		t.Fatalf("story = %+v err=%v", story, err)
	}
	for _, w := range story {
		switch w.TeamID {
		case f.team:
			if w.Answers != 2 || w.Wrong != 1 || w.SolvedAt == nil || w.Points != 100 || w.SolverID != f.user || w.SolverName == "" || w.OpenedAt == nil {
				t.Fatalf("blue story: %+v", w)
			}
		case red:
			if w.Answers != 2 || w.Wrong != 2 || w.SolvedAt != nil || w.Hints != 1 || w.HintsBeforeSolve != 0 {
				t.Fatalf("red story: %+v", w)
			}
		}
	}
	if tasks, terr := repo.StoryTasks(ctx, f.event); terr != nil || len(tasks) != 1 || tasks[0].Name != "Web 1" {
		t.Fatalf("story tasks = %+v err=%v", tasks, terr)
	}
	people, err := repo.StoryPeople(ctx, f.event)
	if err != nil || people.InTeams < 2 || people.Scored != 1 || people.Entered < 1 || people.Registered < people.InTeams {
		t.Fatalf("people = %+v err=%v", people, err)
	}
	if teams[0].LastActionAt == nil || !teams[0].LastActionAt.Equal(at(20)) {
		t.Fatalf("last action = %v", teams[0].LastActionAt)
	}

	// The tables of the archive; the text of an answer is read only when asked for.
	entered, err := repo.FileParticipants(ctx, f.event)
	if err != nil || len(entered) < 2 || entered[0].Name == "" || entered[0].Email == "" || entered[0].TeamName != "Blue" {
		t.Fatalf("file participants = %+v err=%v", entered, err)
	}
	attempts, err := repo.FileAttempts(ctx, f.event, 100)
	if err != nil || len(attempts) != 4 || attempts[0].Answer == "" || attempts[0].TaskName != "Web 1" {
		t.Fatalf("file attempts = %+v err=%v", attempts, err)
	}
	if hints, herr := repo.FileHints(ctx, f.event); herr != nil || len(hints) != 1 || hints[0].TeamName != "Red" || hints[0].Cost != 10 {
		t.Fatalf("file hints = %+v err=%v", hints, herr)
	}
	if answers, aerr := repo.FileFormAnswers(ctx, f.event); aerr != nil || len(answers) != 0 {
		t.Fatalf("file form answers = %+v err=%v", answers, aerr)
	}
	if cases, cerr := repo.FileCases(ctx, f.event, 10); cerr != nil || len(cases) != 0 {
		t.Fatalf("file cases = %+v err=%v", cases, cerr)
	}

	// A hidden team that has done something stays in the table, marked.
	rtExec(t, db, `UPDATE event_teams SET hidden = true WHERE id = $1`, red)
	if hidden, herr := repo.Teams(ctx, f.event, &red); herr != nil || len(hidden) != 1 || !hidden[0].Hidden {
		t.Fatalf("hidden team = %+v err=%v", hidden, herr)
	}
}
