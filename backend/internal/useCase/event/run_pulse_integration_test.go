package event_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type pulseFixture struct {
	*standFixture
	uc    *eventAnalytics.EventAnalyticsUseCase
	clock time.Time
	start time.Time
}

func newPulseFixture(t *testing.T) *pulseFixture {
	t.Helper()
	f := newStandFixture(t)
	f.shiftLifecycle(t, -2*time.Hour, 2*time.Hour)
	var start time.Time
	if err := f.db.Pool.QueryRow(context.Background(), `SELECT start_at FROM events WHERE id = $1`, f.eventID).Scan(&start); err != nil {
		t.Fatal(err)
	}
	p := &pulseFixture{standFixture: f, start: start, clock: start.Add(2 * time.Hour)}
	p.uc = eventAnalytics.New(eventAnalytics.Dependencies{
		Store: eventAnalyticsRepo.New(f.db.Queries), Events: eventRepo.New(f.db.Queries),
		Configs: eventConfigRepo.New(f.db.Queries), Memberships: eventManagerRepo.New(f.db.Queries),
		Now: func() time.Time { return p.clock },
	})
	_ = eventManagerRepo.New
	return p
}

// team adds a counted team (admitted by hand) and returns its id and captain.
func (p *pulseFixture) team(t *testing.T, name string) (uuid.UUID, uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	user, err := userRepo.New(p.db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), strings.ToLower(name)+"@pulse.test", p.start))
	if err != nil {
		t.Fatal(err)
	}
	value, err := eventTeamModel.New(p.eventID, user.ID, name, "pulse-code-"+name, p.start)
	if err != nil {
		t.Fatal(err)
	}
	value.AdmittedManually = true
	formed := p.start
	value.FormedAt = &formed
	stored, err := eventTeamRepo.New(p.db.Queries).Create(ctx, value)
	if err != nil {
		t.Fatal(err)
	}
	return stored.ID, user.ID
}

func (p *pulseFixture) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := p.db.Pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec %q: %v", sql, err)
	}
}

// teamChallenge opens the task for the team (a row of the team's board) and returns its id.
func (p *pulseFixture) teamChallenge(t *testing.T, team, challenge uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	p.exec(t, `INSERT INTO team_challenges (id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at)
		VALUES ($1, $2, $3, $4, 0, '{}', 'ICE{x}', 1, $5)`, id, p.eventID, team, challenge, p.start)
	return id
}

func (p *pulseFixture) attempt(t *testing.T, team, user, teamChallenge uuid.UUID, answer string, correct bool, at time.Time) {
	t.Helper()
	p.exec(t, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`, uuid.Must(uuid.NewV7()), p.eventID, team, teamChallenge, user, answer, correct, at)
	if correct {
		p.exec(t, `INSERT INTO team_challenge_solves (team_challenge_id, solved_at) VALUES ($1, $2) ON CONFLICT DO NOTHING`, teamChallenge, at)
	}
}

func TestRunPulse_Rules(t *testing.T) {
	p := newPulseFixture(t)
	ctx := context.Background()
	blue, red, green := p.blueID, p.redID, uuid.Nil
	green, greenUser := p.team(t, "Green")
	var blueUser, redUser uuid.UUID
	for team, dst := range map[uuid.UUID]*uuid.UUID{blue: &blueUser, red: &redUser} {
		if err := p.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, team).Scan(dst); err != nil {
			t.Fatal(err)
		}
	}
	// A third published task that is withdrawn again: it never shows as unopened.
	hidden := p.attach(t, false)
	p.exec(t, `UPDATE event_challenges SET published = false WHERE id = $1`, hidden)

	blueTC := p.teamChallenge(t, blue, p.staticChallenge)
	redTC := p.teamChallenge(t, red, p.staticChallenge)
	greenTC := p.teamChallenge(t, green, p.staticChallenge)
	smallTC := p.teamChallenge(t, p.smallID, p.staticChallenge)

	// All three counted teams give the same wrong answer (spelling folded); the not admitted team does too, unseen.
	p.attempt(t, blue, blueUser, blueTC, "ICE{nope}", false, p.start.Add(5*time.Minute))
	p.attempt(t, red, redUser, redTC, "  ice{NOPE} ", false, p.start.Add(5*time.Minute))
	p.attempt(t, green, greenUser, greenTC, "ICE{nope}", false, p.start.Add(5*time.Minute))
	p.attempt(t, p.smallID, redUser, smallTC, "ICE{nope}", false, p.start.Add(5*time.Minute))
	// Blue solves five minutes ago: active, not stuck. Red keeps failing: active, stuck. Green is quiet, stuck.
	p.attempt(t, blue, blueUser, blueTC, "ICE{x}", true, p.clock.Add(-5*time.Minute))
	for i := 0; i < 12; i++ {
		p.attempt(t, red, redUser, redTC, "ICE{red"+string(rune('a'+i))+"}", false, p.clock.Add(-time.Duration(20-i)*time.Minute))
	}

	v, err := p.uc.GetRunPulse(ctx, p.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if v.Teams.Total != 3 || v.Teams.Active != 2 {
		t.Fatalf("teams = %+v, want 2 of 3 (the not admitted team is not counted)", v.Teams)
	}
	if v.Solves != 1 || v.LastSolveAt == nil || !v.LastSolveAt.Equal(p.clock.Add(-5*time.Minute)) {
		t.Fatalf("solves = %d at %v", v.Solves, v.LastSolveAt)
	}
	if len(v.SameWrongAnswers) != 1 || v.SameWrongAnswers[0].Teams != 3 || v.SameWrongAnswers[0].Attempts != 3 || v.SameWrongAnswers[0].ChallengeID != p.staticChallenge {
		t.Fatalf("same wrong answers = %+v", v.SameWrongAnswers)
	}
	if v.StuckTotal != 2 || len(v.Stuck) != 2 || v.Stuck[0].Name != "Red" || v.Stuck[1].Name != "Green" {
		t.Fatalf("stuck = %+v total %d", v.Stuck, v.StuckTotal)
	}
	if v.Stuck[0].WrongAttempts != 13 || v.Stuck[0].MinutesWithoutSolve != 120 || v.Stuck[1].WrongAttempts != 1 {
		t.Fatalf("stuck figures = %+v", v.Stuck)
	}
	if len(v.Unopened) != 1 || v.Unopened[0].ChallengeID != p.infraOne || v.Unopened[0].OpenedForMinutes != 120 {
		t.Fatalf("unopened = %+v (only the published, untouched task, open since the start)", v.Unopened)
	}
	if len(v.FailedStands) != 0 {
		t.Fatalf("failed stands = %+v", v.FailedStands)
	}

	// A task opened by a counted team leaves the unopened list; a failed stand shows with a code from the closed list.
	p.exec(t, `INSERT INTO event_activity (event_id, user_id, team_id, kind, subject_id, at) VALUES ($1, $2, $3, 'task_opened', $4, $5)`, p.eventID, blueUser, blue, p.infraOne, p.clock.Add(-time.Minute))
	p.exec(t, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, created_at, readiness, failure_reason, failed_at)
		VALUES ($1, $2, $3, $4, 'group', 'lab', $5, 2, 'ImageUnavailable: registry/web:1', $5)`, uuid.Must(uuid.NewV7()), p.eventID, red, p.infraOne, p.clock.Add(-10*time.Minute))
	p.clock = p.clock.Add(11 * time.Second) // past the report cache
	v, err = p.uc.GetRunPulse(ctx, p.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if len(v.Unopened) != 0 {
		t.Fatalf("unopened after an open = %+v", v.Unopened)
	}
	if len(v.FailedStands) != 1 || v.FailedStandsTotal != 1 || v.FailedStands[0].TeamName != "Red" || v.FailedStands[0].ReasonCode != eventAnalytics.PulseReasonImageUnavailable ||
		v.FailedStands[0].Device != "registry/web:1" || v.FailedStands[0].ChallengeID != p.infraOne {
		t.Fatalf("failed stands = %+v", v.FailedStands)
	}
}

// stage puts the exercise of a task into a part that opens and closes around the fake clock.
func (p *pulseFixture) stage(t *testing.T, name string, opens, closes time.Time, challenges ...uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	p.exec(t, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $6)`, id, p.eventID, name, opens, closes, p.start)
	for _, challenge := range challenges {
		p.exec(t, `UPDATE event_exercises SET stage_id = $1 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $2)`, id, challenge)
	}
	return id
}

// The count starts at the opening of the part that runs for the team, a team with nothing left to solve is never stuck,
// a team outside the part does not count, and the break between parts has no stuck teams and no unopened tasks.
func TestRunPulse_PartsAndNothingLeftToSolve(t *testing.T) {
	p := newPulseFixture(t)
	ctx := context.Background()
	green, greenUser := p.team(t, "Green")
	var blueUser, redUser uuid.UUID
	for team, dst := range map[uuid.UUID]*uuid.UUID{p.blueID: &blueUser, p.redID: &redUser} {
		if err := p.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, team).Scan(dst); err != nil {
			t.Fatal(err)
		}
	}
	// Day 1 opened an hour ago and closes in an hour, with both tasks; the event itself started two hours ago.
	day1 := p.stage(t, "Day 1", p.clock.Add(-time.Hour), p.clock.Add(time.Hour), p.staticChallenge, p.infraOne)
	blueTC := p.teamChallenge(t, p.blueID, p.staticChallenge)
	redTC := p.teamChallenge(t, p.redID, p.staticChallenge)
	greenTC := p.teamChallenge(t, green, p.staticChallenge)
	blueInfra := p.teamChallenge(t, p.blueID, p.infraOne)
	// Wrong answers before the part opened do not count; Red keeps failing inside it.
	p.attempt(t, green, greenUser, greenTC, "ICE{early}", false, p.start.Add(5*time.Minute))
	for i := 0; i < 11; i++ {
		p.attempt(t, p.redID, redUser, redTC, "ICE{r"+string(rune('a'+i))+"}", false, p.clock.Add(-time.Duration(30-i)*time.Minute))
	}
	// Blue solves everything that is open for it long ago and then does nothing: nothing left to solve.
	p.attempt(t, p.blueID, blueUser, blueTC, "ICE{x}", true, p.clock.Add(-50*time.Minute))
	p.attempt(t, p.blueID, blueUser, blueInfra, "ICE{x}", true, p.clock.Add(-45*time.Minute))
	p.exec(t, `UPDATE event_exercises SET stage_id = NULL WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, p.infraOne)
	p.exec(t, `UPDATE event_challenges SET published = false WHERE id = $1`, p.infraOne) // only the static task is open

	v, err := p.uc.GetRunPulse(ctx, p.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if v.Teams.Total != 3 {
		t.Fatalf("teams = %+v", v.Teams)
	}
	if v.StuckTotal != 2 || v.Stuck[0].Name != "Red" || v.Stuck[1].Name != "Green" {
		t.Fatalf("stuck = %+v (Blue has nothing left to solve)", v.Stuck)
	}
	if v.Stuck[0].MinutesWithoutSolve != 60 || v.Stuck[0].WrongAttempts != 11 || v.Stuck[1].WrongAttempts != 0 {
		t.Fatalf("the count starts at the opening of the part: %+v", v.Stuck)
	}

	// A part for one team only: the others have no task open and do not count.
	p.exec(t, `UPDATE event_stages SET participants_mode = 1 WHERE id = $1`, day1)
	p.exec(t, `INSERT INTO event_stage_teams (stage_id, event_id, team_id, added_at) VALUES ($1, $2, $3, $4)`, day1, p.eventID, p.redID, p.start)
	p.clock = p.clock.Add(11 * time.Second)
	if v, err = p.uc.GetRunPulse(ctx, p.eventID); err != nil || v.StuckTotal != 1 || v.Stuck[0].Name != "Red" {
		t.Fatalf("a team outside the part: %+v %v", v.Stuck, err)
	}

	// The break: the part is over and the next one has not opened. Nobody is stuck, nothing is unopened.
	untouched := p.attach(t, false)
	p.exec(t, `UPDATE event_exercises SET stage_id = $1 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $2)`, day1, untouched)
	p.clock = p.clock.Add(11 * time.Second)
	if v, err = p.uc.GetRunPulse(ctx, p.eventID); err != nil || len(v.Unopened) != 1 || v.Unopened[0].ChallengeID != untouched || v.Unopened[0].OpenedForMinutes != 60 {
		t.Fatalf("an untouched task of the running part is unopened: %+v %v", v.Unopened, err)
	}
	p.exec(t, `UPDATE event_stages SET opens_at = $2, closes_at = $3 WHERE id = $1`, day1, p.clock.Add(-2*time.Hour+time.Minute), p.clock.Add(-time.Minute))
	p.clock = p.clock.Add(11 * time.Second)
	if v, err = p.uc.GetRunPulse(ctx, p.eventID); err != nil {
		t.Fatal(err)
	}
	if v.StuckTotal != 0 || len(v.Stuck) != 0 || len(v.Unopened) != 0 || v.Teams.Total != 3 {
		t.Fatalf("break: stuck %+v unopened %+v teams %+v", v.Stuck, v.Unopened, v.Teams)
	}
}

// 200 teams and 20 000 answers: the pulse is read in one go, shared for ten seconds.
func TestRunPulse_ScaleAndCache(t *testing.T) {
	p := newPulseFixture(t)
	ctx := context.Background()
	for i := 0; i < 200; i++ {
		p.team(t, "T"+uuid.Must(uuid.NewV7()).String()[24:])
	}
	p.exec(t, `INSERT INTO team_challenges (id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at)
		SELECT gen_random_uuid(), t.event_id, t.id, $2, 0, '{}', 'ICE{x}', 1, $3 FROM event_teams t WHERE t.event_id = $1 AND NOT t.moderators`, p.eventID, p.staticChallenge, p.start)
	p.exec(t, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
		SELECT gen_random_uuid(), tc.event_id, tc.event_team_id, tc.id, tm.captain_id, 'ICE{wrong' || (g % 7) || '}', false, $2::timestamptz + make_interval(secs => g), $2::timestamptz + make_interval(secs => g)
		FROM team_challenges tc JOIN event_teams tm ON tm.id = tc.event_team_id CROSS JOIN generate_series(1, 100) g WHERE tc.event_id = $1`, p.eventID, p.start)
	var attempts int
	if err := p.db.Pool.QueryRow(ctx, `SELECT count(*) FROM challenge_attempts WHERE event_id = $1`, p.eventID).Scan(&attempts); err != nil || attempts < 20000 {
		t.Fatalf("attempts = %d, %v", attempts, err)
	}
	began := time.Now()
	v, err := p.uc.GetRunPulse(ctx, p.eventID)
	took := time.Since(began)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("run pulse over %d teams and %d answers: %v (stuck %d, same wrong answers %d)", v.Teams.Total, attempts, took, v.StuckTotal, len(v.SameWrongAnswers))
	if v.Teams.Total < 200 || took > 3*time.Second {
		t.Fatalf("teams %d, took %v", v.Teams.Total, took)
	}
	began = time.Now()
	again, err := p.uc.GetRunPulse(ctx, p.eventID)
	if err != nil || !again.AsOf.Equal(v.AsOf) || time.Since(began) > 50*time.Millisecond {
		t.Fatalf("second read must come from the shared cache: %v %v", err, time.Since(began))
	}
}
