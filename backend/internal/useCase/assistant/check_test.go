package assistant_test

import (
	"bytes"
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/cybericebox/cyber-brain-api/braintest"
	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	cbrun "github.com/cybericebox/cyber-brain-api/run"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"
	"google.golang.org/grpc/codes"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantRunRepo"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// memChecks keeps the tasks of checks in memory, over the runs.
type memChecks struct {
	*memRuns
	mu    sync.Mutex
	tasks map[uuid.UUID][]assistantModel.SolveCheckTask
}

func (m *memChecks) CreateCheck(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, most int, now time.Time) error {
	if last, found, _ := m.LatestCheck(ctx, run.ExerciseID); found && last.State.Active() {
		return assistantRunRepo.ErrActive
	}
	if err := m.CreateAll(ctx, []assistantModel.Run{run}, most, now); err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.tasks[run.ID] = slices.Clone(tasks)
	return nil
}
func (m *memChecks) CheckTasks(_ context.Context, run uuid.UUID) ([]assistantModel.SolveCheckTask, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.tasks[run]), nil
}
func (m *memChecks) change(run uuid.UUID, position int, fn func(*assistantModel.SolveCheckTask)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	fn(&m.tasks[run][position])
}
func (m *memChecks) SaveCheckTask(_ context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, _ time.Time) error {
	m.change(run, t.Position, func(have *assistantModel.SolveCheckTask) {
		t.RequestID, t.SolverID, t.SolverAddress, t.SolverEndsAt, t.SolverRemoved = have.RequestID, have.SolverID, have.SolverAddress, have.SolverEndsAt, have.SolverRemoved
		t.Cost, t.Tokens = have.Cost, max(t.Tokens, have.Tokens)
		t.Judged = slices.Clone(t.Judged)
		*have = t
	})
	return nil
}
func (m *memChecks) SetCheckSolver(_ context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, _ time.Time) (bool, error) {
	if m.state(run).State != assistantModel.RunRunning && t.SolverID == "" {
		return false, nil
	}
	m.change(run, t.Position, func(have *assistantModel.SolveCheckTask) {
		have.RequestID, have.SolverID, have.SolverAddress, have.SolverEndsAt, have.SolverRemoved = t.RequestID, t.SolverID, t.SolverAddress, t.SolverEndsAt, false
	})
	return true, nil
}
func (m *memChecks) SetCheckSolverRemoved(_ context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, tokens int64, cost float64, _ time.Time) error {
	m.change(run, t.Position, func(have *assistantModel.SolveCheckTask) {
		if have.SolverRemoved || have.RequestID != t.RequestID {
			return
		}
		have.SolverRemoved, have.Tokens, have.Cost = true, max(have.Tokens, have.TokensBefore+tokens), have.Cost+cost
	})
	return nil
}
func (m *memChecks) SetCheckClient(_ context.Context, run uuid.UUID, client string, _ time.Time) (bool, error) {
	return m.update(run, func(r *assistantModel.Run) bool {
		r.AccessClient = client
		return client == "" || r.State == assistantModel.RunRunning
	}), nil
}
func (m *memChecks) LatestCheck(_ context.Context, exercise uuid.UUID) (assistantModel.Run, bool, error) {
	all := m.all()
	for i := len(all) - 1; i >= 0; i-- {
		if all[i].Role == assistantModel.RoleCheck && all[i].ExerciseID == exercise {
			return all[i], true, nil
		}
	}
	return assistantModel.Run{}, false, nil
}
func (m *memChecks) ChecksWithSolvers(ctx context.Context, _ int) ([]uuid.UUID, error) {
	var out []uuid.UUID
	for _, r := range m.all() {
		tasks, _ := m.CheckTasks(ctx, r.ID)
		if !r.State.Active() && slices.ContainsFunc(tasks, assistantModel.SolveCheckTask.SolverLeft) {
			out = append(out, r.ID)
		}
	}
	return out, nil
}
func (m *memChecks) SetCheckTell(_ context.Context, run uuid.UUID, until time.Time) error {
	m.update(run, func(r *assistantModel.Run) bool { r.TellUntil = until; return true })
	return nil
}
func (m *memChecks) ChecksToTell(context.Context, int) ([]assistantModel.Run, error) {
	return slices.DeleteFunc(m.all(), func(r assistantModel.Run) bool { return r.State.Active() || r.TellUntil.IsZero() }), nil
}
func (m *memChecks) IdleCheckLabs(context.Context, time.Time, int) ([]assistantModel.RunLab, error) {
	return nil, nil
}
func (m *memChecks) CheckStamp(context.Context, uuid.UUID, time.Time) (time.Time, error) {
	return time.Unix(1, 0), nil
}

// fakeSolve is the catalogue: two tasks, the second waits for the first.
type fakeSolve struct {
	mu     sync.Mutex
	plan   exerciseUseCase.SolvePlan
	right  map[uuid.UUID]string
	passed bool
	hash   string
	denied error
	// noBrain refuses who may not work with Cyber Brain.
	noBrain error
	// hold stops the building of a text until it is closed.
	hold  chan struct{}
	joins bool
	// rare: the laboratory does not look at a state soon after an answer.
	rare bool
}

const (
	solveSecret  = "ICE{the-right-one}"
	solvePrivate = "PRIVATE-KEY-OF-THE-RUN"
)

func newFakeSolve() *fakeSolve {
	one, two := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	return &fakeSolve{
		joins: true, hash: "h1", right: map[uuid.UUID]string{one: solveSecret, two: "ICE{second}"},
		plan: exerciseUseCase.SolvePlan{Joins: true, ContentHash: "h1", Tasks: []exerciseUseCase.SolveTask{
			{ID: one, Key: "one", Name: "First"}, {ID: two, Key: "two", Name: "Second", Requires: []string{"one"}},
		}},
	}
}
func (f *fakeSolve) AuthorizeExercise(context.Context, exerciseUseCase.Actor, uuid.UUID, exerciseUseCase.Action) (exerciseUseCase.Access, error) {
	return exerciseUseCase.Access{}, f.denied
}
func (f *fakeSolve) MaySolve(context.Context, exerciseUseCase.Actor, uuid.UUID) (bool, error) {
	return f.noBrain == nil, nil
}
func (f *fakeSolve) AuthorizeSolving(context.Context, exerciseUseCase.Actor) error { return f.noBrain }
func (f *fakeSolve) SolvePlanOf(context.Context, uuid.UUID, uuid.UUID) (exerciseUseCase.SolvePlan, error) {
	return f.plan, nil
}
func (f *fakeSolve) SolveContentHash(context.Context, uuid.UUID) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.hash, nil
}
func (f *fakeSolve) SolveBriefOf(ctx context.Context, _, _, task uuid.UUID) (exerciseUseCase.SolveBrief, error) {
	f.mu.Lock()
	hold := f.hold
	f.mu.Unlock()
	if hold != nil {
		select {
		case <-hold:
		case <-ctx.Done():
			return exerciseUseCase.SolveBrief{}, ctx.Err()
		}
	}
	return exerciseUseCase.SolveBrief{Text: "Find it: " + task.String(), Joins: f.joins, Files: []exerciseUseCase.MaterialFile{{Name: "notes.txt", Data: []byte("read me")}}}, nil
}
func (f *fakeSolve) JudgeSolveAnswer(_ context.Context, _, _, task uuid.UUID, value string) (exerciseUseCase.SolveJudgement, error) {
	if f.right[task] == value {
		return exerciseUseCase.SolveAccepted, nil
	}
	return exerciseUseCase.SolveRejected, nil
}
func (f *fakeSolve) SolveStateCheck(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error) {
	return !f.rare, nil
}
func (f *fakeSolve) SolveStatePassed(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.passed, true, nil
}

// checkLabs gives a WireGuard configuration like the laboratory's.
type checkLabs struct{ *fakeLabs }

func (l checkLabs) MintLabClient(ctx context.Context, owner, deploy uuid.UUID, client string) (string, error) {
	_, err := l.fakeLabs.MintLabClient(ctx, owner, deploy, client)
	return "[Interface]\nPrivateKey = " + solvePrivate + "\n[Peer]\nAllowedIPs = 10.8.3.0/24\n", err
}

type checkRig struct {
	*v2Rig
	checks *memChecks
	labs   *fakeLabs
	solve  *fakeSolve
	deps   assistant.Dependencies
}

func newCheckRig(t *testing.T) *checkRig {
	t.Helper()
	out := &checkRig{checks: &memChecks{memRuns: newMemRuns(), tasks: map[uuid.UUID][]assistantModel.SolveCheckTask{}}, labs: newFakeLabs(), solve: newFakeSolve()}
	out.v2Rig = newV2RigWith(t, func(d *assistant.Dependencies) {
		d.Runs, d.Labs, d.Checks, d.Solve = out.checks.memRuns, checkLabs{out.labs}, out.checks, out.solve
		d.RunPoll, d.RunPause, d.LabSweep = 3*time.Millisecond, time.Millisecond, 20*time.Millisecond
		out.deps = *d
	})
	return out
}

func (r *checkRig) begin(t *testing.T, mutate ...func(*assistant.CheckInput)) assistantModel.Run {
	t.Helper()
	in := assistant.CheckInput{ExerciseID: runExercise, VersionID: runVersion, VariantID: runVariant}
	for _, fn := range mutate {
		fn(&in)
	}
	view, err := r.uc.StartCheck(context.Background(), runActor, in)
	if err != nil {
		t.Fatal(err)
	}
	return *view.Run
}

// lead is a leader of the given process; stop ends its leadership.
func lead(t *testing.T, uc *assistant.UseCase) (stop func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); uc.DriveRuns(ctx) }()
	stop = sync.OnceFunc(func() { cancel(); <-done })
	t.Cleanup(stop)
	return stop
}

func (r *checkRig) task(run uuid.UUID, i int) assistantModel.SolveCheckTask {
	tasks, _ := r.checks.CheckTasks(context.Background(), run)
	return tasks[i]
}

// solver waits until the solving run of a task has begun and gives it.
func (r *checkRig) solver(t *testing.T, run uuid.UUID, i int) braintest.Run {
	t.Helper()
	var out braintest.Run
	eventually(t, "the solving run to begin", func() bool {
		if id := r.task(run, i).SolverID; id != "" {
			out, _ = r.brain.Run(id)
		}
		return out.Text != ""
	})
	return out
}

func (r *checkRig) answer(t *testing.T, id, value string, want cbrun.Judgement) {
	t.Helper()
	n, err := r.brain.EmitAnswer(id, value)
	if err != nil {
		t.Fatal(err)
	}
	eventually(t, "the judgement", func() bool { one, _ := r.brain.Run(id); return one.Judgements[n] != "" })
	if one, _ := r.brain.Run(id); one.Judgements[n] != want {
		t.Fatalf("%q is %q, want %q", value, one.Judgements[n], want)
	}
}

func (r *checkRig) finish(t *testing.T, id string, result cbrun.Result) {
	t.Helper()
	if err := r.brain.FinishRun(id, result); err != nil {
		t.Fatal(err)
	}
}

func (r *checkRig) ended(t *testing.T, run uuid.UUID, want assistantModel.RunState) {
	t.Helper()
	eventually(t, "the check to be "+string(want), func() bool { return r.checks.state(run).State == want })
}

func TestACheckSolvesTheTasksOneAfterAnother(t *testing.T) {
	var logged bytes.Buffer
	var logMu sync.Mutex
	before := log.Logger
	log.Logger = zerolog.New(zerolog.SyncWriter(writerFunc(func(p []byte) (int, error) { logMu.Lock(); defer logMu.Unlock(); return logged.Write(p) })))
	t.Cleanup(func() { log.Logger = before })

	r := newCheckRig(t)
	r.brain.SetRunUse(1500, 0.25)
	run := r.begin(t)
	lead(t, r.uc)
	first := r.solver(t, run.ID, 0)
	if string(first.Files["notes.txt"]) != "read me" || !strings.Contains(first.Network, solvePrivate) || !strings.HasPrefix(first.Text, "Find it") {
		t.Fatalf("%+v", first)
	}
	if err := r.brain.EmitStep(first.ID, cbrun.Step{Number: 1, Kind: "shell", Label: "cat flag", Preview: "it says " + solveSecret, Tokens: 700, At: time.Now()}); err != nil {
		t.Fatal(err)
	}
	r.answer(t, first.ID, "ICE{wrong}", cbrun.Rejected)
	r.answer(t, first.ID, solveSecret, cbrun.Accepted)
	r.finish(t, first.ID, cbrun.Result{Verdict: "solved", Solved: true, Answer: solveSecret, Steps: 1, Tokens: 900, CleanEnd: true, ExpectedMinutes: 15})

	second := r.solver(t, run.ID, 1)
	if gone, _ := r.brain.Run(first.ID); !gone.Ended {
		t.Fatal("a solved task still takes a place at the brain")
	}
	r.finish(t, second.ID, cbrun.Result{Verdict: "gave_up", Steps: 3, Tokens: 100, CleanEnd: true})
	r.ended(t, run.ID, assistantModel.RunFinished)

	one, two := r.task(run.ID, 0), r.task(run.ID, 1)
	if one.Outcome != assistantModel.SolveSolved || one.Tokens != 1500 || one.Cost != 0.25 || one.ExpectedMinutes != 15 || one.Tries != 1 || !one.SolverRemoved {
		t.Fatalf("%+v", one)
	}
	if two.Outcome != assistantModel.SolveUnsolved || two.Reason != "" {
		t.Fatalf("%+v", two)
	}
	if strings.Contains(string(one.Report), solveSecret) || !strings.Contains(string(one.Report), "ICE{wrong}") {
		t.Fatalf("the record keeps the wrong answers and never the right one: %s", one.Report)
	}
	calls := r.labs.called()
	minted, revoked := 0, 0
	for _, c := range calls {
		if strings.HasPrefix(c, "mint:") {
			minted++
		}
		if strings.HasPrefix(c, "revoke:") {
			revoked++
		}
	}
	if minted != 2 || revoked != 2 || r.labs.count("destroy") != 1 || r.checks.state(run.ID).AccessClient != "" {
		t.Fatalf("a client for each task, all gone, and the lab with them: %v", calls)
	}
	logMu.Lock()
	defer logMu.Unlock()
	for _, secret := range []string{solveSecret, "ICE{wrong}", solvePrivate, "cat flag", "it says"} {
		if strings.Contains(logged.String(), secret) {
			t.Fatalf("%q is in the log", secret)
		}
	}
}

type writerFunc func([]byte) (int, error)

func (f writerFunc) Write(p []byte) (int, error) { return f(p) }

func TestACheckOfAChatIsToldToIt(t *testing.T) {
	r := newCheckRig(t)
	r.solve.plan.Tasks = r.solve.plan.Tasks[:1]
	// The chat is the actor's own and has made the module.
	resp, err := r.uc.Proxy(context.Background(), runActor.UserID, assistant.Call{Method: "POST", Path: "/v1/assistant/sessions", Body: strings.NewReader("{}"), ContentLength: 2})
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	var session string
	for id := range r.sessions.rows {
		session = id
	}
	if err = r.brain.SetArchive(session, "m.zip", "cib-exercise/2.0", []byte("zip")); err != nil {
		t.Fatal(err)
	}
	if _, err = r.uc.StartCheck(context.Background(), runActor, assistant.CheckInput{ExerciseID: runExercise, VersionID: runVersion, VariantID: runVariant, Session: session}); !errors.Is(err, assistantModel.ErrAssistantNotFound.Err()) {
		t.Fatalf("a chat that did not make the module: %v", err)
	}
	r.saves.rows[key(session, runActor.UserID)] = assistantModel.Save{Session: session, Author: runActor.UserID, ExerciseID: runExercise}
	run := r.begin(t, func(in *assistant.CheckInput) { in.Session = session })
	lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	r.answer(t, one.ID, solveSecret, cbrun.Accepted)
	r.finish(t, one.ID, cbrun.Result{Verdict: "solved", Solved: true, Steps: 2, CleanEnd: true})
	eventually(t, "the chat to be told", func() bool { c, _ := r.brain.Chat(session); return len(c.Checks) == 1 })
	c, _ := r.brain.Chat(session)
	if got := c.Checks[0]; got.CheckID != run.ID.String() || len(got.Reports) != 1 || got.Reports[0].Task != "First" || !got.Reports[0].Result.Solved || got.Reports[0].Answers[0].Value == solveSecret {
		t.Fatalf("%+v", got)
	}
	eventually(t, "it to be told once", func() bool { return r.checks.state(run.ID).TellUntil.IsZero() })
}

func TestARestartedPlatformGoesOnWithTheRunItPaidFor(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	stop := lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	r.answer(t, one.ID, "ICE{wrong}", cbrun.Rejected)
	stop()
	lead(t, assistant.New(r.deps))
	r.answer(t, one.ID, solveSecret, cbrun.Accepted)
	r.finish(t, one.ID, cbrun.Result{Verdict: "solved", Solved: true, CleanEnd: true})
	eventually(t, "the task to be solved", func() bool { return r.task(run.ID, 0).Outcome == assistantModel.SolveSolved })
	if got := r.task(run.ID, 0); got.SolverID != one.ID || got.Remade || got.Tries != 1 {
		t.Fatalf("%+v", got)
	}
}

func TestARunThatForgotEverythingIsMadeAgainOnce(t *testing.T) {
	r := newCheckRig(t)
	hold := make(chan struct{})
	r.solve.hold = hold
	run := r.begin(t)
	// forget leaves a run at the brain that was never started, though the platform remembers its start.
	forget := func(stop func()) string {
		eventually(t, "the solving run", func() bool { return r.task(run.ID, 0).SolverID != "" })
		stop()
		r.checks.change(run.ID, 0, func(task *assistantModel.SolveCheckTask) { task.StartedAt = r.clock.now() })
		return r.task(run.ID, 0).SolverID
	}
	first := forget(lead(t, r.uc))
	stop := lead(t, r.uc)
	eventually(t, "another run", func() bool {
		got := r.task(run.ID, 0)
		return got.Remade && got.SolverID != "" && got.SolverID != first
	})
	if gone, _ := r.brain.Run(first); !gone.Ended {
		t.Fatal("the lost run still takes a place")
	}
	forget(stop)
	lead(t, r.uc)
	eventually(t, "the task to be given up", func() bool { return r.task(run.ID, 0).State == assistantModel.SolveDone })
	if got := r.task(run.ID, 0); got.Outcome != assistantModel.SolveUnchecked || got.Reason != assistantModel.SolveReasonService {
		t.Fatalf("%+v", got)
	}
	close(hold)
	r.ended(t, run.ID, assistantModel.RunFinished)
	if got := r.task(run.ID, 1); got.Outcome != assistantModel.SolveLocked || got.RequestID != "" {
		t.Fatalf("a task that waits for an unsolved one is never paid for: %+v", got)
	}
}

func TestStoppingACheckFreesItsPlaceAtOnce(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	stop := lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	stop() // no leader does it: the stop itself
	if _, err := r.uc.StopCheck(context.Background(), runActor, runExercise); err != nil {
		t.Fatal(err)
	}
	if gone, _ := r.brain.Run(one.ID); !gone.Ended {
		t.Fatal("the run was not removed by the stop")
	}
	lead(t, r.uc)
	r.ended(t, run.ID, assistantModel.RunStopped)
	if a, b := r.task(run.ID, 0), r.task(run.ID, 1); a.Reason != assistantModel.SolveReasonStopped || b.Reason != assistantModel.SolveReasonStopped || b.RequestID != "" {
		t.Fatalf("%+v %+v", a, b)
	}
	if r.labs.count("destroy") != 1 {
		t.Fatal("the lab stays")
	}
}

func TestAStopWhileARunIsFollowed(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	if _, err := r.uc.StopCheck(context.Background(), runActor, runExercise); err != nil {
		t.Fatal(err)
	}
	r.ended(t, run.ID, assistantModel.RunStopped)
	if gone, _ := r.brain.Run(one.ID); !gone.Ended || r.task(run.ID, 0).Reason != assistantModel.SolveReasonStopped {
		t.Fatalf("%+v", r.task(run.ID, 0))
	}
}

func TestAFullBrainIsAskedAgainWithTheSameRequest(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	r.brain.RefuseByLimit(cbchat.LimitAllRuns, 2)
	lead(t, r.uc)
	r.solver(t, run.ID, 0)
	if got := r.task(run.ID, 0); got.Remade {
		t.Fatalf("%+v", got)
	}
}

func TestTooManyWrongAnswersStopTheRun(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	stop := lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	stop()
	r.checks.change(run.ID, 0, func(task *assistantModel.SolveCheckTask) { task.Tries = assistantModel.SolveTaskTries - 1 })
	lead(t, r.uc)
	r.answer(t, one.ID, "ICE{wrong}", cbrun.Rejected)
	eventually(t, "the stop", func() bool { got, _ := r.brain.Run(one.ID); return got.Stops > 0 })
	r.finish(t, one.ID, cbrun.Result{Verdict: "stopped"})
	r.ended(t, run.ID, assistantModel.RunFinished)
	if got := r.task(run.ID, 0); got.Outcome != assistantModel.SolveUnsolved || got.Reason != assistantModel.SolveReasonTries {
		t.Fatalf("%+v", got)
	}
}

func TestATaskJudgedByTheLabAndANetworkThatDoesNotAnswer(t *testing.T) {
	r := newCheckRig(t)
	r.solve.plan.Tasks[0].State = true
	run := r.begin(t)
	lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	r.answer(t, one.ID, "done", cbrun.Rejected)
	r.solve.mu.Lock()
	r.solve.passed = true
	r.solve.mu.Unlock()
	r.answer(t, one.ID, "done", cbrun.Accepted)
	r.brain.RefuseNetwork(true)
	r.finish(t, one.ID, cbrun.Result{Verdict: "solved", CleanEnd: true})
	r.ended(t, run.ID, assistantModel.RunFinished)
	if a, b := r.task(run.ID, 0), r.task(run.ID, 1); a.Outcome != assistantModel.SolveSolved || b.Outcome != assistantModel.SolveUnchecked || b.Reason != assistantModel.SolveReasonNetwork || !b.SolverRemoved {
		t.Fatalf("%+v %+v", a, b)
	}
}

// A lab that looks at the state seldom has said "not passed" before the answer: that does not make the answer wrong.
func TestAStateThatIsNotLookedAtInTimeIsNotAWrongAnswer(t *testing.T) {
	r := newCheckRig(t)
	r.solve.plan.Tasks, r.solve.rare = r.solve.plan.Tasks[:1], true
	r.solve.plan.Tasks[0].State = true
	run := r.begin(t)
	lead(t, r.uc)
	one := r.solver(t, run.ID, 0)
	r.answer(t, one.ID, "done", cbrun.Unknown)
	r.finish(t, one.ID, cbrun.Result{Verdict: "unsolved", CleanEnd: true})
	r.ended(t, run.ID, assistantModel.RunFinished)
	if a := r.task(run.ID, 0); a.Outcome != assistantModel.SolveUnchecked || a.Reason != assistantModel.SolveReasonJudge {
		t.Fatalf("%+v", a)
	}
}

func TestWhoMayCheckAndWhen(t *testing.T) {
	r := newCheckRig(t)
	ctx := context.Background()
	in := assistant.CheckInput{ExerciseID: runExercise, VersionID: runVersion, VariantID: runVariant}
	if view, err := r.uc.Check(ctx, runActor, runExercise); err != nil || !view.Available || view.Run != nil {
		t.Fatalf("%+v %v", view, err)
	}
	denied := errors.New("denied")
	r.solve.denied, r.labs.authErr = denied, denied
	if _, err := r.uc.Check(ctx, runActor, runExercise); !errors.Is(err, denied) {
		t.Fatalf("the record is for who may edit the module: %v", err)
	}
	if _, err := r.uc.StopCheck(ctx, runActor, runExercise); !errors.Is(err, denied) {
		t.Fatal(err)
	}
	if _, err := r.uc.StartCheck(ctx, runActor, in); !errors.Is(err, denied) || r.labs.deploys() != 0 {
		t.Fatalf("%v", err)
	}
	r.solve.denied, r.labs.authErr = nil, nil

	r.solve.noBrain = denied
	if _, err := r.uc.StartCheck(ctx, runActor, in); !errors.Is(err, denied) || r.labs.deploys() != 0 {
		t.Fatalf("a check spends what only who works with Cyber Brain may spend: %v", err)
	}
	if view, err := r.uc.Check(ctx, runActor, runExercise); err != nil || view.Available {
		t.Fatalf("%+v %v", view, err)
	}
	r.solve.noBrain = nil

	r.solve.plan.Tasks[0].WebOnly, r.solve.plan.Tasks[1].WebOnly = true, true
	if _, err := r.uc.StartCheck(ctx, runActor, in); !errors.Is(err, assistantModel.ErrAssistantCheckNothing.Err()) {
		t.Fatal(err)
	}
	r.solve.plan.Tasks[0].WebOnly = false
	r.begin(t)
	if _, err := r.uc.StartCheck(ctx, runActor, in); !errors.Is(err, assistantModel.ErrAssistantCheckActive.Err()) || r.labs.deploys() != 1 {
		t.Fatalf("%v", err)
	}
	r.solve.hash = "h2"
	if view, err := r.uc.Check(ctx, runActor, runExercise); err != nil || !view.Changed || len(view.Tasks) != 2 || view.Tasks[1].Reason != assistantModel.SolveReasonWeb {
		t.Fatalf("%+v %v", view, err)
	}
}

func TestABrainThatSolvesNothingOffersNoCheck(t *testing.T) {
	r := newCheckRig(t)
	none := int32(0)
	r.brain.SetServerState(&brainv2.GetServerStateResponse{Limits: &brainv2.Limits{Runs: &none}})
	if view, err := r.uc.Check(context.Background(), runActor, runExercise); err != nil || view.Available {
		t.Fatalf("%+v %v", view, err)
	}

	// One that says nothing of it is found out by the start, and is not offered after it.
	r = newCheckRig(t)
	run := r.begin(t)
	r.brain.FailController(codes.Unimplemented)
	lead(t, r.uc)
	r.ended(t, run.ID, assistantModel.RunFailed)
	if view, err := r.uc.Check(context.Background(), runActor, runExercise); err != nil || view.Available || view.Run.FailureReason != assistantModel.FailureStartRefused {
		t.Fatalf("%+v %v", view, err)
	}
	if r.labs.count("destroy") != 1 {
		t.Fatal("the lab stays")
	}

	bare := newV2Rig(t)
	if view, err := bare.uc.Check(context.Background(), runActor, runExercise); err != nil || view.Available {
		t.Fatalf("%+v %v", view, err)
	}
}

func TestALabThatFailsEndsTheCheck(t *testing.T) {
	r := newCheckRig(t)
	run := r.begin(t)
	r.labs.mu.Lock()
	r.labs.failed = true
	r.labs.mu.Unlock()
	lead(t, r.uc)
	r.ended(t, run.ID, assistantModel.RunFailed)
	if got := r.task(run.ID, 0); got.Reason != assistantModel.SolveReasonLab || got.RequestID != "" {
		t.Fatalf("%+v", got)
	}
}
